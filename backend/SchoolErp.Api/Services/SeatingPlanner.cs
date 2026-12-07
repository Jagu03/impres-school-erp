namespace SchoolErp.Api.Services;

/// <summary>
/// Works out exam seats for a seating plan (Exam Seating Allocation). Pure logic: the caller loads the students and
/// rooms and saves the result with SchoolAcad.MergeExamSeatAllocation, which checks every seat again.
///
/// Room layout: row 1 is the front, column 1 the students' left; desk number = (row - 1) * columns + column;
/// seat 1 is the leftmost seat of a desk. A "group" is a standard in the plan (GroupOrder 1, 2, 3 ...).
///
/// Patterns
///  - Desk: desk by desk from the front; the right seat takes the 1st standard, the left the 2nd, the middle the 3rd.
///  - VerticalMixed: column by column, front to back; standards alternate down each seat column and between
///    neighbouring columns (a chessboard), so no one has the same standard beside or in front.
///  - VerticalSame: column by column; each seat column takes one standard, the next column the next standard.
/// When the wanted standard has nobody left, another standard that does not clash with the neighbours is used;
/// if every choice clashes and there is room to spare later, the seat is left empty; otherwise the student is seated
/// anyway and the seat is counted in <see cref="Result.SameSideBySide"/>.
/// </summary>
public static class SeatingPlanner
{
    public record Student(int StudentId, int Group);
    /// <summary>Blocked: desks not used. Damaged: (desk, seat) pairs that cannot be sat on.</summary>
    public record Room(int RoomId, int Rows, int Columns, ISet<int> Blocked, ISet<(int Desk, int Seat)>? Damaged = null);
    public record Seat(int StudentId, int RoomId, int DeskNo, int SeatNo, int Group);
    public record RoomUse(int RoomId, int Seated, int Seats);
    public record Result(List<Seat> Seats, int Capacity, int SameSideBySide, List<RoomUse> Rooms);

    private record Slot(int RoomId, int Row, int Col, int SeatNo, int Columns);

    /// <summary>Seat numbers (1 = left) in the order the standards are given: right, left, middle.</summary>
    private static int[] DeskOrder(int seats) => seats switch { 1 => [1], 2 => [2, 1], _ => [3, 1, 2] };

    public static int Capacity(IEnumerable<Room> rooms, int seatsPerDesk)
        => rooms.Sum(r => (r.Rows * r.Columns - r.Blocked.Count(b => b >= 1 && b <= r.Rows * r.Columns)) * seatsPerDesk
                          - (r.Damaged ?? new HashSet<(int, int)>()).Count(d => d.Desk >= 1 && d.Desk <= r.Rows * r.Columns && !r.Blocked.Contains(d.Desk)
                                                                                 && d.Seat >= 1 && d.Seat <= seatsPerDesk));

    public static Result Plan(IReadOnlyList<Student> students, IReadOnlyList<Room> rooms, string pattern, int seatsPerDesk)
    {
        var s = Math.Clamp(seatsPerDesk, 1, 3);
        var groups = students.Select(x => x.Group).Distinct().OrderBy(g => g).ToList();
        var queues = groups.ToDictionary(g => g, g => new Queue<Student>(students.Where(x => x.Group == g)));
        var vertical = pattern is "VerticalMixed" or "VerticalSame";

        // every usable seat, in the order it is filled
        var slots = new List<Slot>();
        foreach (var r in rooms)
        {
            bool Usable(int row, int col, int seat) => !r.Blocked.Contains((row - 1) * r.Columns + col)
                                                       && !(r.Damaged?.Contains(((row - 1) * r.Columns + col, seat)) ?? false);
            if (vertical)
                for (var col = 1; col <= r.Columns; col++)
                    for (var seat = 1; seat <= s; seat++)
                        for (var row = 1; row <= r.Rows; row++)
                        { if (Usable(row, col, seat)) slots.Add(new Slot(r.RoomId, row, col, seat, r.Columns)); }
            else
                for (var row = 1; row <= r.Rows; row++)
                    for (var col = 1; col <= r.Columns; col++)
                        foreach (var seat in DeskOrder(s))
                            if (Usable(row, col, seat)) slots.Add(new Slot(r.RoomId, row, col, seat, r.Columns));
        }

        var placed = new Dictionary<(int Room, int Row, int Col, int Seat), int>();   // seat -> group
        var seats = new List<Seat>();
        var clashes = 0;
        var left = students.Count;
        List<int> Active() => groups.Where(g => queues[g].Count > 0).ToList();
        List<int> active = Active();
        int? columnGroup = null;

        for (var i = 0; i < slots.Count && left > 0; i++)
        {
            var sl = slots[i];
            var seatColumn = (sl.Col - 1) * s + (sl.SeatNo - 1);           // 0-based, across the room from the left
            // the wanted standard for this seat
            int? want;
            if (pattern == "Desk")
            {
                if (i == 0 || slots[i - 1].RoomId != sl.RoomId || slots[i - 1].Row != sl.Row || slots[i - 1].Col != sl.Col)
                    active = Active();                                         // a new desk: the standards still waiting
                var p = Array.IndexOf(DeskOrder(s), sl.SeatNo);
                want = active.Count == 0 ? null : active[p % active.Count];
            }
            else
            {
                if (sl.Row == 1 || i == 0 || slots[i - 1].RoomId != sl.RoomId || slots[i - 1].Col != sl.Col || slots[i - 1].SeatNo != sl.SeatNo)
                {
                    active = Active();                                         // a new seat column
                    columnGroup = active.Count == 0 ? null : active[seatColumn % active.Count];
                }
                want = pattern == "VerticalSame" || active.Count == 0 ? columnGroup
                     : active[(sl.Row - 1 + seatColumn) % active.Count];
            }

            // neighbours already seated: the same desk, and (VerticalMixed) the seat in front
            bool Clash(int g)
            {
                for (var k = 1; k <= s; k++)
                    if (k != sl.SeatNo && placed.TryGetValue((sl.RoomId, sl.Row, sl.Col, k), out var n) && n == g) return true;
                return pattern == "VerticalMixed" && placed.TryGetValue((sl.RoomId, sl.Row - 1, sl.Col, sl.SeatNo), out var f) && f == g;
            }

            int? pick = want is int w && queues[w].Count > 0 && !Clash(w) ? w
                : groups.Where(g => queues[g].Count > 0 && !Clash(g)).OrderByDescending(g => queues[g].Count).Cast<int?>().FirstOrDefault();
            if (pick is null)
            {
                var slotsAfter = slots.Count - i - 1;
                if (slotsAfter >= left) continue;                              // room to spare: leave this seat empty
                pick = want is int w2 && queues[w2].Count > 0 ? w2 : groups.Where(g => queues[g].Count > 0).OrderByDescending(g => queues[g].Count).First();
                clashes++;
            }
            var st = queues[pick.Value].Dequeue();
            left--;
            var desk = (sl.Row - 1) * sl.Columns + sl.Col;
            placed[(sl.RoomId, sl.Row, sl.Col, sl.SeatNo)] = pick.Value;
            seats.Add(new Seat(st.StudentId, sl.RoomId, desk, sl.SeatNo, pick.Value));
        }

        var capacity = Capacity(rooms, s);
        var use = rooms.Select(r => new RoomUse(r.RoomId, seats.Count(x => x.RoomId == r.RoomId), Capacity([r], s))).ToList();
        return new Result(seats, capacity, clashes, use);
    }

    /// <summary>"3-1, 7-2" → {(3, 1), (7, 2)}.</summary>
    public static HashSet<(int Desk, int Seat)> ParseDamaged(string? text)
        => (text ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                       .Select(x => x.Split('-'))
                       .Where(p => p.Length == 2 && int.TryParse(p[0], out _) && int.TryParse(p[1], out _))
                       .Select(p => (int.Parse(p[0]), int.Parse(p[1]))).ToHashSet();

    /// <summary>"7, 12" → {7, 12}.</summary>
    public static HashSet<int> ParseBlocked(string? text)
        => (text ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                       .Select(x => int.TryParse(x, out var n) ? n : 0).Where(n => n > 0).ToHashSet();
}
