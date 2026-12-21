# SCH00002 demo school: run after 9:30 on the presentation morning. Fills today's missing attendance, opens the main fee
# counter and takes 14 demo payments. Safe to run twice.
$s = 'DESKTOP-BOS5QL8\SQL2022'
sqlcmd -S $s -E -C -I -b -d SchoolErp_SCH00002 -i "$PSScriptRoot\attendance-fill.sql"
sqlcmd -S $s -E -C -I -b -d SchoolErp_SCH00002 -v CloseDay=0 -i "$PSScriptRoot\fees-today.sql"
