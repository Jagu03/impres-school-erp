import MasterPage from './components/MasterPage.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Admission from './pages/Admission.jsx';
import { AdmissionChecklist, BulkAdmit, QuickAdmission } from './pages/AdmissionFast.jsx';
import StudentRecords from './pages/StudentRecords.jsx';
import Users from './pages/Users.jsx';
import ScreenRights from './pages/ScreenRights.jsx';
import Timetable from './pages/Timetable.jsx';
import AltTimetable from './pages/AltTimetable.jsx';
import Attendance from './pages/Attendance.jsx';
import Staff from './pages/Staff.jsx';
import ElectiveAllocation from './pages/ElectiveAllocation.jsx';
import StudentElectives from './pages/StudentElectives.jsx';
import LessonPlan from './pages/LessonPlan.jsx';
import Homework from './pages/Homework.jsx';
import HomeworkSubmission from './pages/HomeworkSubmission.jsx';
import Assignments from './pages/Assignments.jsx';
import Calendar from './pages/Calendar.jsx';
import { MarkEntry, MarkVerify } from './pages/Marks.jsx';
import GradeCard from './pages/GradeCard.jsx';
import StudentMovement from './pages/StudentMovement.jsx';
import SchoolProfile from './pages/SchoolProfile.jsx';
import ApplicationImport from './pages/ApplicationImport.jsx';
import TransferCertificate from './pages/TransferCertificate.jsx';
import PreviousSchool from './pages/PreviousSchool.jsx';
import MyProfile from './pages/MyProfile.jsx';
import StudentDocuments from './pages/StudentDocuments.jsx';
import UsageReport from './pages/UsageReport.jsx';
import { GradeScale, gradeRangeCheck } from './pages/GradeScale.jsx';
import { TestScheduleBoard, RetestBoard, testScheduleCheck } from './pages/TestScheduleBoard.jsx';
import { ApplicationBoard } from './pages/ApplicationBoard.jsx';
import { AllotmentBoard } from './pages/AllotmentBoard.jsx';
import { AlumniBoard } from './pages/Alumni.jsx';
import { EmailIcon, FacebookIcon, InstagramIcon, LinkedInIcon, PhoneIcon, WebIcon } from './components/brandIcons.jsx';
import Suggestions from './pages/Suggestions.jsx';
import RollNumbers from './pages/RollNumbers.jsx';
import IdCards from './pages/IdCards.jsx';
import { LeaveRequest, LeaveApproval } from './pages/Leave.jsx';
import StaffAttendance from './pages/StaffAttendance.jsx';
import StaffProfile from './pages/StaffProfile.jsx';
import AccessLog from './pages/AccessLog.jsx';
import AskAI from './pages/AskAI.jsx';
import { BedAvailability, HostelAllocation, HostelDashboard, HostelStudents } from './pages/Hostel.jsx';
import { DutyRoster, HostelStaffAttendance, WardenLeave, WardenLeaveApproval } from './pages/HostelStaff.jsx';
import WardenAdmins, { HostelCards, RoomTypeCards, ShiftCards } from './pages/HostelMasters.jsx';
import { HostelGate, HostelMaintenance, HostelReports, HostelStudentAttendance, HostelVisitors, StudentHostelLeave } from './pages/HostelOps.jsx';
import { AssignmentCards, AttendantCards, DriverCards, RouteCards, RouteSchedule, StopList, StudentTransport, TransportDashboard, VehicleCards } from './pages/Transport.jsx';
import { FuelLog, VehicleCost, VehicleExpenses } from './pages/TransportCost.jsx';
import { DriverAttendance, DriverLeave, DriverLeaveApproval } from './pages/TransportDriver.jsx';
import { GpsSetup, LiveTracking } from './pages/TransportGps.jsx';
import { MyTrip } from './pages/TransportPhone.jsx';
import { IncidentRegister } from './pages/TransportIncident.jsx';
import { MyTransport, RouteChangeRequests } from './pages/TransportRouteChange.jsx';
import { MyAlerts, ParentAlerts } from './pages/HostelParentAlerts.jsx';
import { QrGate, QrScan } from './pages/StaffQr.jsx';
import SpecialClasses from './pages/SpecialClasses.jsx';
import TimetableFinalize from './pages/TimetableFinalize.jsx';
import CertificateDesigner from './pages/CertificateDesigner.jsx';
import JoiningLetterDesigner from './pages/JoiningLetterDesigner.jsx';
import MedicalRegister from './pages/MedicalRegister.jsx';
import { noticeFilesFor } from './components/NoticeFiles.jsx';
import ExamReports from './pages/ExamReports.jsx';
import { CashCounters, CounterSession, FeeCollection, FeeDashboard, FeeDemands, FeeHeads, FeeOutstanding, FeeReceipts, FeeReports, FeeStructure, FinancialYears } from './pages/Fees.jsx';
import { DueReports, FineManagement, ScholarshipApproval, Scholarships } from './pages/FeesMore.jsx';
import { ServiceFeeStatus, ServiceFees } from './pages/FeesService.jsx';
import { AdvanceRefunds, CarryForward, ChequeBounce } from './pages/FeesBilling.jsx';
import { MyFees, OnlinePayments } from './pages/FeesOnline.jsx';
import { ExamRoomLayout, MyExamSeat, SeatingAllocation, SeatingReports } from './pages/ExamSeating.jsx';
import OtpSecurity from './pages/OtpSecurity.jsx';
import { ApiMonitor, IpControl } from './pages/ApiMonitor.jsx';
import { ClassTeachers, MarkScheme, StaffPasswords, StaffRoles } from './pages/StaffAdmin.jsx';
import { ClassSectionBoard } from './components/ClassBoards.jsx';
import Certificates from './pages/Certificates.jsx';
import StudentLeave from './pages/StudentLeave.jsx';
import { LeaveTypeBoard } from './pages/LeaveTypeBoard.jsx';

const GENDERS = ['Male', 'Female', 'Other'];

/**
 * Master screens described as data; each one is rendered by the generic MasterPage and saved through
 * its Merge procedure. Field names are the procedure's columns / parameters in camelCase
 * (AcadYearId -> acadYearId). `display` shows a joined name column from the Fetch procedure in the grid.
 */
export const masterConfigs = {
  // ---- Transport Management (masters; dashboard, student transport and route schedule are in pages/Transport.jsx) ----
  TRANSPORT_ROUTE: {
    title: 'Routes', singular: 'Route', key: 'routeId', renderList: RouteCards, deleteName: (r) => `${r.routeName}${r.routeCode ? ` (${r.routeCode})` : ''}`,
    note: 'A route is the path a vehicle takes, e.g. R1 Gandhipuram. Add its pickup / drop points in Pickup / Drop Points, then give it a vehicle and driver in Vehicle Assignment. Untick Active to stop using it (only when no vehicle runs on it).',
    defaults: { isActive: true },
    fields: [
      { name: 'routeCode', label: 'Route code', required: true, maxLength: 20, unique: true, placeholder: 'e.g. R1' },
      { name: 'routeName', label: 'Route name', required: true, maxLength: 100, unique: true, placeholder: 'e.g. Gandhipuram - Peelamedu' },
      { name: 'distanceKm', label: 'Total distance (km)', type: 'number', min: 0, max: 300, step: 0.1 },
      { name: 'stops', label: 'Stops', form: false },
      { name: 'vehicles', label: 'Vehicles', form: false },
      { name: 'students', label: 'Students', form: false },
      { name: 'description', label: 'Description', type: 'textarea', maxLength: 500, list: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  TRANSPORT_STOP: {
    title: 'Pickup / Drop Points', singular: 'Pickup / Drop Point', key: 'stopId', renderList: StopList, deleteName: (r) => `${r.stopName}${r.routeName ? ` - ${r.routeName}` : ''}`,
    note: 'Number the points in the order the vehicle reaches them in the morning. Morning time = pickup time; evening time = drop-off time.',
    defaults: { isActive: true },
    fields: [
      { name: 'routeId', label: 'Route', type: 'select', lookup: 'transport-routes', display: 'routeName', required: true },
      { name: 'stopOrder', label: 'Stop no.', type: 'number', required: true, min: 1, max: 99 },
      { name: 'stopName', label: 'Point name', required: true, maxLength: 100 },
      { name: 'landmark', label: 'Landmark', maxLength: 200 },
      { name: 'morningTime', label: 'Morning pickup time', type: 'time' },
      { name: 'eveningTime', label: 'Evening drop time', type: 'time' },
      { name: 'distanceKm', label: 'Distance from school (km)', type: 'number', min: 0, max: 300, step: 0.1 },
      { name: 'students', label: 'Students', form: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  TRANSPORT_VEHICLE: {
    title: 'Vehicles', singular: 'Vehicle', key: 'vehicleId', renderList: VehicleCards, deleteName: (r) => `${r.vehicleName}${r.registrationNo ? ` (${r.registrationNo})` : ''}`,
    note: 'The registration number and chassis number must be unique. The GPS tracking ID is kept for live tracking later.',
    defaults: { isActive: true, vehicleType: 'Bus', seatingCapacity: 40 },
    fields: [
      { name: 'vehicleName', label: 'Vehicle name', required: true, maxLength: 100, unique: true, placeholder: 'e.g. Bus 1' },
      { name: 'vehicleType', label: 'Vehicle type', type: 'options', options: ['Bus', 'Mini Bus', 'Van', 'Car'], required: true, kind: 'type' },
      { name: 'vehicleModel', label: 'Model', maxLength: 100, placeholder: 'e.g. Tata Starbus' },
      { name: 'manufactureYear', label: 'Year', type: 'number', min: 1980, max: 2100 },
      { name: 'registrationNo', label: 'Registration no.', required: true, maxLength: 20, unique: true, placeholder: 'e.g. TN38AB1234' },
      { name: 'chassisNo', label: 'Chassis no.', maxLength: 30 },
      { name: 'seatingCapacity', label: 'Seats', type: 'number', required: true, min: 1, max: 90 },
      { name: 'gpsTrackingId', label: 'GPS tracking ID', maxLength: 50 },
      { name: 'currentRoute', label: 'Route', form: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  TRANSPORT_DRIVER: {
    title: 'Drivers', singular: 'Driver', key: 'driverId', renderList: DriverCards, deleteName: (r) => r.driverName ?? 'this driver',
    note: 'Pick the driver from Staff Details (add them there first). Leave contact and address empty to use the staff record. A driver with an expired license cannot be given a vehicle.',
    defaults: { isActive: true, licenseType: 'Transport' },
    fields: [
      { name: 'staffId', label: 'Staff member', type: 'select', lookup: 'staff', display: 'driverName', required: true },
      { name: 'licenseNo', label: 'License no.', required: true, maxLength: 30, unique: true },
      { name: 'licenseType', label: 'License type', type: 'options', options: ['LMV', 'Transport', 'HMV'], required: true, kind: 'type' },
      { name: 'licenseExpiry', label: 'License valid till', type: 'date', required: true },
      { name: 'licenseStatus', label: 'License', form: false },
      { name: 'badgeNo', label: 'Badge no.', maxLength: 30 },
      { name: 'experienceYears', label: 'Experience (years)', type: 'number', min: 0, max: 60, step: 0.5 },
      { name: 'contactNumber', label: 'Contact number', maxLength: 15 },
      { name: 'address', label: 'Address', type: 'textarea', maxLength: 500, list: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  TRANSPORT_ATTENDANT: {
    title: 'Bus Attendants', singular: 'Attendant', key: 'attendantId', renderList: AttendantCards, deleteName: (r) => r.attendantName ?? 'this attendant',
    note: 'Pick the attendant (conductor / helper) from Staff Details, then the bus run they ride and when. A bus run has one attendant per session. Record the police verification and first-aid training. Attendance and leave are on the Driver & Attendant screens (Attendants switch).',
    defaults: { isActive: true, role: 'Attendant', dutySession: 'Both', firstAidTrained: false },
    fields: [
      { name: 'staffId', label: 'Staff member', type: 'select', lookup: 'staff', display: 'attendantName', required: true },
      { name: 'role', label: 'Role', type: 'options', options: ['Attendant', 'Conductor', 'Helper'], required: true, kind: 'type' },
      { name: 'assignmentId', label: 'Bus run (route · vehicle)', type: 'select', lookup: 'transport-runs', display: 'currentRoute' },
      { name: 'dutySession', label: 'Rides in', type: 'options', options: ['Morning', 'Evening', 'Both'], kind: 'type' },
      { name: 'policeVerifiedOn', label: 'Police verification date', type: 'date' },
      { name: 'policeVerificationRef', label: 'Verification ref. no.', maxLength: 50, list: false },
      { name: 'policeStatus', label: 'Police check', form: false },
      { name: 'firstAidTrained', label: 'First-aid trained', type: 'checkbox' },
      { name: 'firstAidValidTill', label: 'First-aid certificate valid till', type: 'date', list: false },
      { name: 'contactNumber', label: 'Contact number', maxLength: 15 },
      { name: 'remarks', label: 'Remarks', maxLength: 300, list: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  TRANSPORT_ASSIGNMENT: {
    title: 'Vehicle Assignment', singular: 'Vehicle Assignment', key: 'assignmentId', renderList: AssignmentCards, deleteName: (r) => `${r.vehicleName ?? 'Vehicle'} on ${r.routeName ?? 'route'}`,
    note: 'Give a vehicle and a driver to a route. A vehicle or driver cannot run two routes in the same session. Fill the morning times, the evening times or both, as per the route type.',
    defaults: { isActive: true, routeType: 'Both' },
    fields: [
      { name: 'routeId', label: 'Route', type: 'select', lookup: 'transport-routes', display: 'routeName', required: true },
      { name: 'vehicleId', label: 'Vehicle', type: 'select', lookup: 'transport-vehicles', display: 'vehicleName', required: true },
      { name: 'driverId', label: 'Driver', type: 'select', lookup: 'transport-drivers', display: 'driverName', required: true },
      { name: 'routeType', label: 'Route type', type: 'options', options: ['Morning', 'Evening', 'Both'], required: true, kind: 'type' },
      { name: 'morningDeparture', label: 'Morning departure', type: 'time' },
      { name: 'morningArrival', label: 'Morning arrival (school)', type: 'time' },
      { name: 'eveningDeparture', label: 'Evening departure (school)', type: 'time' },
      { name: 'eveningArrival', label: 'Evening arrival (last stop)', type: 'time' },
      { name: 'effectiveFrom', label: 'Effective from', type: 'date' },
      { name: 'remarks', label: 'Remarks', maxLength: 300, list: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  // ---- Hostel Management (masters; the other hostel screens are in pages/Hostel.jsx) ----
  HOSTEL: {
    title: 'Hostel Master', singular: 'Hostel', key: 'hostelId', renderList: HostelCards, deleteName: (r) => r.hostelName,
    note: 'Occupied students and free beds are worked out from the room allocations. Untick Active to stop using a hostel (only when nobody stays in it).',
    defaults: { isActive: true, hostelType: 'Boys', capacity: 100 },
    fields: [
      { name: 'hostelName', label: 'Hostel name', required: true, maxLength: 100, unique: true },
      { name: 'hostelType', label: 'Hostel type', type: 'options', options: ['Boys', 'Girls'], required: true, kind: 'type' },
      { name: 'wardenStaffId', label: 'Warden', type: 'select', lookup: 'staff', display: 'wardenName' },
      { name: 'blockFloorInfo', label: 'Blocks / floors', maxLength: 200, placeholder: 'e.g. Block A, floors 1-3' },
      { name: 'capacity', label: 'Student capacity', type: 'number', required: true, min: 1, max: 5000 },
      { name: 'occupiedStudents', label: 'Occupied students', form: false },
      { name: 'freeBeds', label: 'Free beds', form: false },
      { name: 'facilities', label: 'Hostel facilities', type: 'textarea', maxLength: 1000, list: false },
      { name: 'hostelDetails', label: 'Hostel details', type: 'textarea', maxLength: 1000, list: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  HOSTEL_ROOM_TYPE: {
    title: 'Hostel Room Types', singular: 'Room Type', key: 'hostelRoomTypeId', deleteName: (r) => r.roomTypeName, renderList: RoomTypeCards,
    note: 'For example Single AC, Single Non-AC, Double Sharing. Tick the facilities the room type has.',
    defaults: { isActive: true, hasAC: false, hasWifi: false, hasTV: false, hasStudyDesk: true, hasWardrobe: true, hasAttachedBathroom: false },
    fields: [
      { name: 'roomTypeName', label: 'Room type', required: true, maxLength: 50, unique: true, kind: 'type' },
      { name: 'bedCount', label: 'Number of beds', type: 'number', min: 1, max: 20 },
      { name: 'configuration', label: 'Room configuration', maxLength: 300, placeholder: 'e.g. 2 beds, 2 cupboards, 1 table' },
      { name: 'hasAC', label: 'AC', type: 'checkbox' },
      { name: 'hasWifi', label: 'Wi-Fi', type: 'checkbox' },
      { name: 'hasTV', label: 'TV', type: 'checkbox' },
      { name: 'hasStudyDesk', label: 'Study table', type: 'checkbox' },
      { name: 'hasWardrobe', label: 'Cupboard / wardrobe', type: 'checkbox' },
      { name: 'hasAttachedBathroom', label: 'Attached bathroom', type: 'checkbox' },
      { name: 'rooms', label: 'Rooms', form: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  HOSTEL_SHIFT: {
    title: 'Warden Shifts', singular: 'Shift', key: 'shiftId', renderList: ShiftCards, deleteName: (r) => `${r.shiftName} shift`,
    note: 'Morning, Evening and Night are made for you. An end time earlier than the start time means the shift ends the next morning.',
    defaults: { isActive: true },
    fields: [
      { name: 'shiftName', label: 'Shift', required: true, maxLength: 30, unique: true, kind: 'type' },
      { name: 'startTime', label: 'Start time', type: 'time', required: true },
      { name: 'endTime', label: 'End time', type: 'time', required: true },
      { name: 'overnight', label: 'Ends next day', type: 'checkbox', form: false },
      { name: 'wardens', label: 'People', form: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  HOSTEL_WARDEN: {
    title: 'Wardens & Hostel Staff', singular: 'Warden / Staff', key: 'wardenId', deleteName: (r) => `${r.wardenName} (${r.staffRole})`,
    note: 'Pick the person from Staff Details: name, employee ID and phone come from there. Leave the contact number empty to use their mobile number.',
    defaults: { isActive: true, staffRole: 'Warden' },
    fields: [
      { name: 'staffId', label: 'Staff member', type: 'select', lookup: 'staff', display: 'wardenName', required: true },
      { name: 'employeeId', label: 'Employee ID', form: false },
      { name: 'staffRole', label: 'Role', type: 'options', options: ['Warden', 'Assistant Warden', 'Hostel Staff'], required: true, kind: 'type' },
      { name: 'hostelId', label: 'Assigned hostel', type: 'select', lookup: 'hostels', display: 'hostelName', required: true },
      { name: 'blockFloor', label: 'Block / floor', maxLength: 50 },
      { name: 'shiftId', label: 'Shift', type: 'select', lookup: 'hostel-shifts', display: 'shiftName', required: true, kind: 'type' },
      { name: 'contactNumber', label: 'Contact number', maxLength: 15, pattern: '^[0-9+]{10,15}$', patternMessage: 'Contact number: 10 to 15 digits.' },
      { name: 'experienceYears', label: 'Work experience (years)', type: 'number', min: 0, max: 60, step: 0.5 },
      { name: 'onLeaveToday', label: 'On leave today', type: 'checkbox', form: false },
      { name: 'substituteToday', label: 'Substitute today', form: false },
      { name: 'remarks', label: 'Remarks', type: 'textarea', maxLength: 500, list: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  HOSTEL_ROOM: {
    title: 'Hostel Rooms', singular: 'Room', key: 'hostelRoomId', deleteName: (r) => `${r.hostelName} - Room ${r.roomNo}`,
    note: 'Capacity creates the beds (Bed 1, Bed 2 …). "Occupied" shows by itself when every bed is taken; choose Maintenance to stop new allocations.',
    defaults: { isActive: true, roomStatus: 'Available', capacity: 2 },
    fields: [
      { name: 'hostelId', label: 'Hostel', type: 'select', lookup: 'hostels', display: 'hostelName', required: true },
      { name: 'roomNo', label: 'Room no', required: true, maxLength: 20 },
      { name: 'blockFloor', label: 'Block / floor', maxLength: 50, placeholder: 'e.g. Block A / Floor 1' },
      { name: 'hostelRoomTypeId', label: 'Room type', type: 'select', lookup: 'hostel-room-types', display: 'roomTypeName', required: true, kind: 'type' },
      { name: 'capacity', label: 'Capacity (beds)', type: 'number', required: true, min: 1, max: 20 },
      { name: 'occupiedBeds', label: 'Occupied beds', form: false },
      { name: 'roomStatus', label: 'Room status', type: 'options', options: ['Available', 'Occupied', 'Maintenance'], required: true, kind: 'type' },
      { name: 'facilities', label: 'Room facilities', type: 'textarea', maxLength: 500, list: false },
      { name: 'roomDetails', label: 'Room details', type: 'textarea', maxLength: 500, list: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  ACADEMIC_YEAR: {
    title: 'Academic Year', key: 'acadYearId',
    note: 'The active year is the current year. Making a year active makes the others inactive.',
    defaults: { isActive: true },
    fields: [
      { name: 'yearName', label: 'Year', required: true, maxLength: 100, unique: true, pattern: '^\\d{4}-\\d{2}$', patternMessage: 'Year: use the form 2026-27.' },
      { name: 'fromDate', label: 'From date', type: 'date', required: true },
      { name: 'toDate', label: 'To date', type: 'date', required: true },
      { name: 'isActive', label: 'Active (current year)', type: 'checkbox' },
    ],
  },
  CLASS: {
    title: 'Class', key: 'classId', deleteName: (r) => r.className,
    defaults: { isActive: true },
    fields: [
      { name: 'className', label: 'Class name', required: true, maxLength: 100, unique: true },
      { name: 'displayOrder', label: 'Display order (promotion order)', type: 'number', required: true, min: 0 },
      { name: 'remarks', label: 'Remarks', maxLength: 1000, list: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  SECTION: {
    title: 'Section', key: 'sectionId', deleteName: (r) => `Section ${r.sectionName}`,
    defaults: { isActive: true },
    fields: [
      { name: 'sectionName', label: 'Section name', required: true, maxLength: 50, unique: true },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  CLASS_SECTION: {
    title: 'Class-Section Allotment', singular: 'Allotment', key: 'classSectionAllotmentId', renderList: ClassSectionBoard, deleteName: (r) => `${r.className} - ${r.sectionName} (${r.yearName})`,
    defaults: { isActive: true, maxStrength: 40 },
    fields: [
      { name: 'acadYearId', label: 'Academic year', type: 'select', lookup: 'academic-years', display: 'yearName', required: true },
      { name: 'classId', label: 'Class', type: 'select', lookup: 'classes', display: 'className', required: true },
      { name: 'sectionId', label: 'Section', type: 'select', lookup: 'sections', display: 'sectionName', required: true },
      { name: 'classTeacherStaffId', label: 'Class teacher', type: 'select', lookup: 'teachers', display: 'staffName' },
      { name: 'homeRoomId', label: 'Home room', type: 'select', lookup: 'rooms', display: 'homeRoomNo' },
      { name: 'maxStrength', label: 'Max strength', type: 'number', min: 1 },
      { name: 'strength', label: 'Strength', form: false },
      { name: 'remarks', label: 'Remarks', maxLength: 1000, list: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  SUBJECT_TYPE: {
    title: 'Subject Type', key: 'subjectTypeId', deleteName: (r) => r.subjectTypeName,
    defaults: { isActive: true, displayOrder: 1 },
    fields: [
      { name: 'subjectTypeName', label: 'Subject type', required: true, maxLength: 50, kind: 'type', unique: true },
      { name: 'displayOrder', label: 'Display order', type: 'number', min: 0 },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  SUBJECT: {
    title: 'Subject', key: 'subjectId', deleteName: (r) => r.subjectName,
    defaults: { isActive: true, isElective: false, hasComponents: false, displayOrder: 1 },
    fields: [
      { name: 'subjectName', label: 'Subject name', required: true, maxLength: 100, unique: true },
      { name: 'subjectCode', label: 'Code', maxLength: 20, unique: true },
      { name: 'displayOrder', label: 'Display order', type: 'number', min: 0 },
      { name: 'isElective', label: 'Elective (only via an elective group)', type: 'checkbox' },
      { name: 'hasComponents', label: 'Has components (Theory / Practical …)', type: 'checkbox' },
      { name: 'remarks', label: 'Remarks', maxLength: 1000, list: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  CLASS_SUBJECT: {
    title: 'Class-Subject Allocation', singular: 'Allocation', key: 'classSubjectAllotmentId', deleteName: (r) => `${r.className} - ${r.subjectOrGroup ?? r.subjectName ?? 'subject'}`,
    note: 'Pick either a subject (compulsory) or an elective group, not both.',
    defaults: { isActive: true, isCompulsory: true },
    fields: [
      { name: 'acadYearId', label: 'Academic year', type: 'select', lookup: 'academic-years', display: 'yearName', required: true },
      { name: 'classId', label: 'Class', type: 'select', lookup: 'classes', display: 'className', required: true },
      { name: 'subjectId', label: 'Subject', type: 'select', lookup: 'subjects', display: 'subjectOrGroup' },
      { name: 'electiveGroupId', label: 'Elective group', type: 'select', lookup: 'elective-groups', list: false },
      { name: 'periodsPerWeek', label: 'Periods per week', type: 'number', min: 0, max: 60 },
      { name: 'isCompulsory', label: 'Compulsory', type: 'checkbox' },
      { name: 'remarks', label: 'Remarks', maxLength: 1000, list: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  ROOM_TYPE: {
    title: 'Room Type Master', singular: 'Room Type', key: 'roomTypeId', deleteName: (r) => r.roomTypeName,
    defaults: { isActive: true },
    fields: [
      { name: 'roomTypeName', label: 'Room type', required: true, maxLength: 50, kind: 'type', unique: true },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  ROOM: {
    title: 'Room Master', singular: 'Room', key: 'roomId', deleteName: (r) => `Room ${r.roomNo}`,
    defaults: { isActive: true, roomStatus: 'Available', capacity: 40 },
    fields: [
      { name: 'roomNo', label: 'Room no', required: true, maxLength: 20, unique: true },
      { name: 'roomName', label: 'Room name', maxLength: 100 },
      { name: 'roomTypeId', label: 'Room type', type: 'select', lookup: 'room-types', display: 'roomTypeName', required: true, kind: 'type' },
      { name: 'buildingName', label: 'Building', maxLength: 100 },
      { name: 'floorNo', label: 'Floor', type: 'number', min: 0, max: 255 },
      { name: 'capacity', label: 'Capacity', type: 'number', required: true, min: 1 },
      { name: 'roomStatus', label: 'Status', type: 'options', options: ['Available', 'UnderMaintenance', 'Closed'], required: true, kind: 'type' },
      { name: 'remarks', label: 'Remarks', maxLength: 1000, list: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  PERIOD: {
    title: 'Period Master', singular: 'Period', key: 'periodId', deleteName: (r) => r.periodName,
    defaults: { isBreak: false, isActive: true },
    fields: [
      { name: 'periodNo', label: 'Period no', type: 'number', required: true, min: 1, max: 255, unique: true },
      { name: 'periodName', label: 'Period name', required: true, maxLength: 50, kind: 'type', typeWhen: (r) => r.isBreak, unique: true },
      { name: 'startTime', label: 'Start time', type: 'time', required: true },
      { name: 'endTime', label: 'End time', type: 'time', required: true },
      { name: 'isBreak', label: 'Break / lunch', type: 'checkbox' },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  TEACHER_SUBJECT: {
    title: 'Teacher-Subject Allotment', singular: 'Allotment', key: 'teacherSubjectAllotmentId',
    note: 'Who teaches which subject to which class-section. The Timetable Planner offers only these pairs.',
    renderList: AllotmentBoard,
    defaults: { isActive: true },
    fields: [
      { name: 'classSectionAllotmentId', label: 'Class-section', type: 'select', lookup: 'class-sections', display: 'classSectionName', required: true },
      { name: 'subjectId', label: 'Subject', type: 'select', lookup: 'subjects', display: 'subjectName', required: true },
      { name: 'staffId', label: 'Teacher', type: 'select', lookup: 'teachers', display: 'staffName', required: true },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  SUBJECT_COMPONENT: {
    title: 'Subject Component Mapping', singular: 'Component', key: 'subjectComponentId',
    note: 'Split a subject into parts with their own marks, e.g. Computer Science = Theory 70 + Practical 30. '
      + 'Only subjects with "Has components" ticked in Subject master are listed.',
    defaults: { isActive: true, displayOrder: 1 },
    fields: [
      { name: 'subjectId', label: 'Subject', type: 'select', lookup: 'component-subjects', display: 'subjectName', required: true },
      { name: 'subjectTypeId', label: 'Component (subject type)', type: 'select', lookup: 'subject-types', display: 'subjectTypeName', required: true, kind: 'type' },
      { name: 'maxMarks', label: 'Max marks', type: 'number', min: 0, step: 0.5 },
      { name: 'passMarks', label: 'Pass marks', type: 'number', min: 0, step: 0.5 },
      { name: 'displayOrder', label: 'Display order', type: 'number', min: 0 },
      { name: 'subjectTotalMarks', label: 'Subject total', form: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  STUDENT_APPLICATION: {
    title: 'Student Application Form', singular: 'Application', key: 'applicationId',
    note: 'Pending applications are approved or rejected in Student Admission. Only pending applications can be edited. '
      + 'Use "Application forms" to give parents a fillable PDF / Excel form and import the filled forms.',
    headerExtra: ApplicationImport,
    renderList: ApplicationBoard,
    defaults: {},
    fields: [
      { name: 'applicationNo', label: 'Application no', form: false },
      { name: 'acadYearId', label: 'Academic year', type: 'select', lookup: 'academic-years', display: 'yearName', required: true, list: false },
      { name: 'applyingClassId', label: 'Class applied', type: 'select', lookup: 'classes', display: 'className', required: true },
      { name: 'firstName', label: 'First name', required: true, maxLength: 100, list: false },
      { name: 'middleName', label: 'Middle name', maxLength: 100, list: false },
      { name: 'lastName', label: 'Last name', maxLength: 100, list: false },
      { name: 'studentName', label: 'Student name', form: false },
      { name: 'dob', label: 'Date of birth', type: 'date', required: true },
      { name: 'gender', label: 'Gender', type: 'options', options: GENDERS, required: true, kind: 'type' },
      { name: 'fatherName', label: "Father's name", maxLength: 100 },
      { name: 'fatherMobileNo', label: "Father's mobile", maxLength: 15 },
      { name: 'motherName', label: "Mother's name", maxLength: 100, list: false },
      { name: 'motherMobileNo', label: "Mother's mobile", maxLength: 15, list: false },
      { name: 'email', label: 'Email', type: 'email', maxLength: 150, list: false },
      { name: 'previousSchool', label: 'Previous school', maxLength: 200, list: false },
      { name: 'address', label: 'Address', type: 'textarea', maxLength: 500, list: false, wide: true },
      { name: 'applicationStatus', label: 'Status', form: false, kind: 'type' },
    ],
  },
  FACILITY: {
    title: 'Facility Management', singular: 'Facility', key: 'facilityId', deleteName: (r) => r.facilityName,
    note: 'Things a room can have (projector, smart board, AC …). Map them to rooms in Room-Facility Mapping.',
    defaults: { isActive: true },
    fields: [
      { name: 'facilityName', label: 'Facility', required: true, maxLength: 100, unique: true },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  ROOM_FACILITY: {
    title: 'Room-Facility Mapping', singular: 'Room Facility', key: 'roomFacilityId', deleteName: (r) => `${r.facilityName} in ${r.roomDisplayName ?? 'room'}`,
    defaults: { isActive: true, quantity: 1 },
    fields: [
      { name: 'roomId', label: 'Room', type: 'select', lookup: 'rooms', display: 'roomDisplayName', required: true },
      { name: 'roomTypeName', label: 'Room type', form: false, kind: 'type' },
      { name: 'facilityId', label: 'Facility', type: 'select', lookup: 'facilities', display: 'facilityName', required: true },
      { name: 'quantity', label: 'Quantity', type: 'number', min: 1, required: true },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  GRADE: {
    title: 'Grade Creation', singular: 'Grade', key: 'gradeId', deleteName: (r) => `Grade ${r.gradeName}`,
    note: 'A percentage gets the grade whose range it falls in. Active ranges must not overlap.',
    defaults: { isActive: true, isPass: true, displayOrder: 1 },
    renderList: GradeScale,
    extraCheck: gradeRangeCheck,
    fields: [
      { name: 'gradeName', label: 'Grade', required: true, maxLength: 10, kind: 'type', unique: true, pattern: '^[A-Za-z][A-Za-z0-9+-]{0,4}$', patternMessage: 'Grade: a short code such as A+, A1, B2 or O.' },
      { name: 'minPercentage', label: 'Min %', type: 'number', min: 0, max: 100, step: 0.01, required: true },
      { name: 'maxPercentage', label: 'Max %', type: 'number', min: 0, max: 100, step: 0.01, required: true },
      { name: 'gradePoint', label: 'Grade point (out of 10)', type: 'number', min: 0, max: 10, step: 0.1, required: true },
      { name: 'description', label: 'Academic details (description)', maxLength: 100, required: true, wide: true,
        hint: 'e.g. Exceptional performance across all assessed subjects' },
      { name: 'isPass', label: 'Pass grade', type: 'checkbox' },
      { name: 'displayOrder', label: 'Display order', type: 'number', min: 0, list: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  TEST: {
    title: 'Test Creation', singular: 'Test', key: 'testId', deleteName: (r) => r.testName,
    note: 'Create the tests of a year here, then schedule each subject paper in Test Date Scheduling.',
    defaults: { isActive: true, testType: 'Unit Test', maxMarks: 50, passMarks: 18 },
    fields: [
      { name: 'acadYearId', label: 'Academic year', type: 'select', lookup: 'academic-years', display: 'yearName', required: true },
      { name: 'testName', label: 'Test name', required: true, maxLength: 100, unique: true, uniqueWithin: ['acadYearId'] },
      { name: 'testType', label: 'Type', type: 'options', required: true,
        options: ['Unit Test', 'Monthly Test', 'Mid Term', 'Term Exam', 'Annual Exam', 'Other'], kind: 'type' },
      { name: 'maxMarks', label: 'Max marks', type: 'number', min: 1, step: 0.5, required: true },
      { name: 'passMarks', label: 'Pass marks', type: 'number', min: 0, step: 0.5, required: true },
      { name: 'weightage', label: 'Weightage %', type: 'number', min: 0, max: 100, step: 0.5 },
      { name: 'startDate', label: 'From', type: 'date' },
      { name: 'endDate', label: 'To', type: 'date' },
      { name: 'paperCount', label: 'Papers', form: false },
      { name: 'description', label: 'Description', type: 'textarea', maxLength: 1000, list: false, wide: true },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  TEST_SCHEDULE: {
    title: 'Test Date Scheduling', singular: 'Test Paper', key: 'testScheduleId',
    note: 'One row per subject paper. Max / pass marks are taken from the test when left empty. '
      + 'Class-section, room and invigilator clashes are refused.',
    defaults: { isActive: true, startTime: '09:30:00', endTime: '11:00:00' },
    renderList: TestScheduleBoard,
    extraCheck: testScheduleCheck,
    fields: [
      { name: 'testId', label: 'Test', type: 'select', lookup: 'tests', display: 'testName', required: true },
      { name: 'teacherSubjectAllotmentId', label: 'Class-section / subject', type: 'select', lookup: 'teacher-allotments', list: false, required: true, wide: true },
      { name: 'classSectionName', label: 'Class-section', form: false },
      { name: 'subjectName', label: 'Subject', form: false },
      { name: 'testDate', label: 'Date', type: 'date', required: true },
      { name: 'startTime', label: 'Start', type: 'time', required: true },
      { name: 'endTime', label: 'End', type: 'time', required: true },
      { name: 'roomId', label: 'Room', type: 'select', lookup: 'rooms', display: 'roomNo' },
      { name: 'invigilatorStaffId', label: 'Invigilator', type: 'select', lookup: 'staff', display: 'invigilatorName' },
      { name: 'maxMarks', label: 'Max', type: 'number', min: 1, step: 0.5 },
      { name: 'passMarks', label: 'Pass', type: 'number', min: 0, step: 0.5 },
      { name: 'syllabus', label: 'Syllabus / portions', type: 'textarea', maxLength: 1000, list: false, wide: true },
      { name: 'markStatus', label: 'Marks', form: false, kind: 'type' },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  RETEST_SCHEDULE: {
    title: 'Re-Test Scheduling', singular: 'Re-Test', key: 'testScheduleId',
    note: 'Pick a paper whose marks are submitted. Only the students who failed or were absent sit the re-test; '
      + 'their better mark is used in the grade card.',
    defaults: { isActive: true, startTime: '09:30:00', endTime: '11:00:00' },
    renderList: RetestBoard,
    extraCheck: testScheduleCheck,
    fields: [
      { name: 'parentTestScheduleId', label: 'Original paper', type: 'select', lookup: 'retest-papers', display: 'parentPaper', required: true, wide: true },
      { name: 'testDate', label: 'Re-test date', type: 'date', required: true },
      { name: 'startTime', label: 'Start', type: 'time', required: true },
      { name: 'endTime', label: 'End', type: 'time', required: true },
      { name: 'roomId', label: 'Room', type: 'select', lookup: 'rooms', display: 'roomNo' },
      { name: 'invigilatorStaffId', label: 'Invigilator', type: 'select', lookup: 'staff', display: 'invigilatorName' },
      { name: 'maxMarks', label: 'Max', type: 'number', min: 1, step: 0.5 },
      { name: 'passMarks', label: 'Pass', type: 'number', min: 0, step: 0.5 },
      { name: 'studentCount', label: 'Students', form: false },
      { name: 'syllabus', label: 'Syllabus / portions', type: 'textarea', maxLength: 1000, list: false, wide: true },
      { name: 'markStatus', label: 'Marks', form: false, kind: 'type' },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  ASSIGNMENT: {
    title: 'Assignment Management', singular: 'Assignment', key: 'assignmentId',
    note: 'Projects and longer work for a class-section. Students see an assignment once it is published.',
    defaults: { isActive: true, isPublished: false, assignmentType: 'Individual' },
    fields: [
      { name: 'teacherSubjectAllotmentId', label: 'Class-section / subject', type: 'select', lookup: 'teacher-allotments', display: 'allotmentDisplayName', required: true, wide: true },
      { name: 'title', label: 'Title', required: true, maxLength: 200 },
      { name: 'assignmentType', label: 'Type', type: 'options', options: ['Individual', 'Group', 'Project', 'Presentation', 'Other'], required: true, kind: 'type' },
      { name: 'assignedDate', label: 'Assigned', type: 'date' },
      { name: 'dueDate', label: 'Due', type: 'date', required: true },
      { name: 'maxMarks', label: 'Max marks', type: 'number', min: 1, step: 0.5 },
      { name: 'description', label: 'Description', type: 'textarea', maxLength: 2000, wide: true, rows: 3 },
      { name: 'attachmentPath', label: 'Attachment link', maxLength: 500, list: false, wide: true },
      { name: 'isPublished', label: 'Published', type: 'checkbox' },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  CIRCULAR: {
    title: 'Circular Management', singular: 'Circular', key: 'circularId', deleteName: (r) => `${r.circularNo ?? ''} ${r.subject}`.trim(),
    note: 'The circular number is generated. A class can be chosen only for Students / Parents circulars. Attach PDF, pictures, Word or Excel files (up to 10 MB each).',
    reader: { title: 'Circulars', note: 'Notices from the school.' },
    ...noticeFilesFor('circular', 'circularId'),
    defaults: { isActive: true, isPublished: false, audience: 'All' },
    fields: [
      { name: 'circularNo', label: 'No', form: false },
      { name: 'circularDate', label: 'Date', type: 'date' },
      { name: 'subject', label: 'Subject', required: true, maxLength: 200 },
      { name: 'audience', label: 'Audience', type: 'options', options: ['All', 'Staff', 'Students', 'Parents'], required: true, kind: 'type' },
      { name: 'classId', label: 'Class', type: 'select', lookup: 'classes', display: 'className' },
      { name: 'content', label: 'Content', type: 'textarea', required: true, maxLength: 4000, wide: true, rows: 4 },
      { name: 'attachmentPath', label: 'Attachment link', maxLength: 500, list: false, wide: true },
      { name: 'isPublished', label: 'Published', type: 'checkbox' },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  ANNOUNCEMENT: {
    title: 'Announcement Management', singular: 'Announcement', key: 'announcementId', deleteName: (r) => r.title,
    note: 'Shown to its audience between the two dates once published. A class-section can be chosen only for Students. Attach PDF, pictures, Word or Excel files (up to 10 MB each).',
    ...noticeFilesFor('announcement', 'announcementId'),
    defaults: { isActive: true, isPublished: true, audience: 'All', priority: 'Normal' },
    fields: [
      { name: 'title', label: 'Title', required: true, maxLength: 200 },
      { name: 'message', label: 'Message', type: 'textarea', required: true, maxLength: 2000, wide: true, rows: 3 },
      { name: 'audience', label: 'Audience', type: 'options', options: ['All', 'Staff', 'Students'], required: true, kind: 'type' },
      { name: 'classSectionAllotmentId', label: 'Class-section', type: 'select', lookup: 'class-sections', display: 'classSectionName' },
      { name: 'priority', label: 'Priority', type: 'options', options: ['Normal', 'High', 'Urgent'], required: true, kind: 'type' },
      { name: 'startDate', label: 'Show from', type: 'date', required: true },
      { name: 'endDate', label: 'Show until', type: 'date', required: true },
      { name: 'isPublished', label: 'Published', type: 'checkbox' },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  EVENT: {
    title: 'Event Management', singular: 'Event', key: 'eventId', deleteName: (r) => r.eventTitle,
    note: 'Tick no class for a whole-school event. Holiday-category events are skipped by attendance. '
      + 'Teachers and students see published events only.',
    defaults: { isActive: true, isPublished: true },
    fields: [
      { name: 'acadYearId', label: 'Academic year', type: 'select', lookup: 'academic-years', display: 'yearName', required: true, list: false },
      { name: 'eventTitle', label: 'Event', required: true, maxLength: 200 },
      { name: 'eventCategoryId', label: 'Category', type: 'select', lookup: 'event-categories', display: 'categoryName', required: true, kind: 'type', colorFrom: 'colorCode' },
      { name: 'startDate', label: 'From', type: 'date', required: true },
      { name: 'endDate', label: 'To', type: 'date' },
      { name: 'startTime', label: 'Start time', type: 'time', list: false },
      { name: 'endTime', label: 'End time', type: 'time', list: false },
      { name: 'venue', label: 'Venue', maxLength: 200 },
      { name: 'roomId', label: 'Room', type: 'select', lookup: 'rooms', display: 'roomNo', list: false },
      { name: 'classIds', label: 'Classes (none = all)', type: 'multiselect', lookup: 'classes', display: 'classNames', wide: true },
      { name: 'description', label: 'Description', type: 'textarea', maxLength: 2000, list: false, wide: true },
      { name: 'isPublished', label: 'Published', type: 'checkbox' },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  CALENDAR: {
    title: 'Event Categories', singular: 'Category', key: 'eventCategoryId',
    note: 'Holiday categories mark non-working days (attendance is not taken on them).',
    defaults: { isActive: true, isHoliday: false, displayOrder: 1, colorCode: '#2457C5' },
    fields: [
      { name: 'categoryName', label: 'Category', required: true, maxLength: 100, kind: 'type', colorFrom: 'colorCode', unique: true },
      { name: 'colorCode', label: 'Colour', type: 'color' },
      { name: 'isHoliday', label: 'Holiday', type: 'checkbox' },
      { name: 'displayOrder', label: 'Order', type: 'number', min: 0 },
      { name: 'eventCount', label: 'Events', form: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  DOCUMENT_TYPE: {
    title: 'Document Type Master', singular: 'Document Type', key: 'documentTypeId',
    note: 'The documents collected from every student (Birth Certificate, Aadhaar Card, Previous School TC ...). '
      + 'Each one gets its own upload option in Student Documents. Required documents are flagged when missing.',
    defaults: { isActive: true, isMandatory: false, needsDocumentNo: false, displayOrder: 1 },
    fields: [
      { name: 'documentTypeName', label: 'Document', required: true, maxLength: 100, unique: true },
      { name: 'description', label: 'Description / hint', maxLength: 300, wide: true },
      { name: 'isMandatory', label: 'Required for every student', type: 'checkbox' },
      { name: 'needsDocumentNo', label: 'Ask for the document number', type: 'checkbox' },
      { name: 'displayOrder', label: 'Order', type: 'number', min: 0, max: 999 },
      { name: 'uploadedCount', label: 'Uploaded', form: false },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  ALUMNI: {
    title: 'Alumni Details', singular: 'Alumnus', key: 'alumniId',
    note: 'Former students: higher studies, skills, work and how to reach them. Pick the student to fill the name, roll number, '
      + 'admission number and last class automatically, or type the name for older batches.',
    renderList: AlumniBoard,
    defaults: { isActive: true, isEmployed: false, passedOutYear: new Date().getFullYear() },
    fields: [
      { name: 'studentId', label: 'Student (from records)', type: 'select', lookup: 'alumni-candidates', list: false, hint: 'Optional — leave empty for students from before the ERP',
        section: { title: 'Who', icon: '🎓', color: '#2457c5' } },
      { name: 'studentName', label: 'Student name', maxLength: 200, hint: 'Filled from the record when a student is picked' },
      { name: 'rollNo', label: 'Roll number', type: 'number', min: 1, max: 999, list: false },
      { name: 'admissionNo', label: 'Admission number', maxLength: 30, list: false },
      { name: 'lastClass', label: 'Last class', maxLength: 60, placeholder: 'e.g. Class 12 - A' },
      { name: 'passedOutYear', label: 'Year passed out', type: 'number', min: 1950, max: new Date().getFullYear() + 1, required: true },
      { name: 'collegeName', label: 'College / university', maxLength: 200, wide: true, placeholder: 'e.g. PSG College of Technology',
        section: { title: 'Higher studies', icon: '📚', color: '#7c3aed' } },
      { name: 'course', label: 'Course', maxLength: 150, placeholder: 'e.g. B.E. Computer Science' },
      { name: 'higherEducation', label: 'Higher education details', type: 'textarea', maxLength: 500, wide: true, rows: 2, list: false },
      { name: 'skills', label: 'Skills (comma separated)', maxLength: 500, wide: true, list: false, placeholder: 'e.g. Python, Public speaking, Design' },
      { name: 'achievements', label: 'Achievements', type: 'textarea', maxLength: 1000, wide: true, rows: 2, list: false },
      { name: 'employer', label: 'Employer', maxLength: 200, hint: 'Required when "Currently employed" is on',
        section: { title: 'Work', icon: '💼', color: '#1f8a4c' } },
      { name: 'jobTitle', label: 'Job title', maxLength: 150, list: false },
      { name: 'workLocation', label: 'Work location', maxLength: 150, list: false, placeholder: 'e.g. Chennai' },
      { name: 'email', label: 'Email', maxLength: 150, icon: <EmailIcon />, placeholder: 'name@example.com',
        section: { title: 'Stay in touch', icon: '🤝', color: '#db2777' } },
      { name: 'mobileNo', label: 'Mobile', maxLength: 20, list: false, icon: <PhoneIcon />, placeholder: '10-digit mobile' },
      { name: 'linkedInUrl', label: 'LinkedIn', maxLength: 300, list: false, icon: <LinkedInIcon />, placeholder: 'linkedin.com/in/name',
        pattern: '^(https?://)?[\\w-]+(\\.[\\w-]+)+(/\\S*)?$', patternMessage: 'LinkedIn: paste the profile link, e.g. linkedin.com/in/name.' },
      { name: 'instagramUrl', label: 'Instagram', maxLength: 300, list: false, icon: <InstagramIcon />, placeholder: '@name or instagram.com/name',
        pattern: '^(@[\\w.]{1,30}|(https?://)?[\\w-]+(\\.[\\w-]+)+(/\\S*)?)$', patternMessage: 'Instagram: write @name or paste the profile link.' },
      { name: 'facebookUrl', label: 'Facebook', maxLength: 300, list: false, icon: <FacebookIcon />, placeholder: 'facebook.com/name',
        pattern: '^(https?://)?[\\w-]+(\\.[\\w-]+)+(/\\S*)?$', patternMessage: 'Facebook: paste the profile link, e.g. facebook.com/name.' },
      { name: 'otherProfileUrl', label: 'Other profile / website', maxLength: 300, list: false, icon: <WebIcon />, placeholder: 'https://…',
        pattern: '^(https?://)?[\\w-]+(\\.[\\w-]+)+(/\\S*)?$', patternMessage: 'Website: enter a link such as https://example.com.' },
      { name: 'remarks', label: 'Remarks', maxLength: 500, wide: true, list: false },
      { name: 'isEmployed', label: 'Currently employed', type: 'checkbox' },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },  LEAVE_TYPE: {
    title: 'Leave Types', singular: 'Leave Type', key: 'leaveTypeId', renderList: LeaveTypeBoard,
    note: 'The kinds of leave staff can take, and how many days in a year. Enter 0 days for no limit.',
    defaults: { isActive: true, isPaid: true, displayOrder: 1, daysPerYear: 12 },
    fields: [
      { name: 'leaveTypeName', label: 'Leave type', required: true, maxLength: 50, unique: true },
      { name: 'shortCode', label: 'Short code', required: true, maxLength: 5, kind: 'type' },
      { name: 'daysPerYear', label: 'Days per year', type: 'number', min: 0, max: 365, step: 0.5 },
      { name: 'isPaid', label: 'Paid leave', type: 'checkbox' },
      { name: 'displayOrder', label: 'Order', type: 'number', min: 0, max: 255 },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
  LETTER_TEMPLATE: {
    title: 'Joining Letter Templates', singular: 'Template', key: 'letterTemplateId',
    note: 'Placeholders filled for each staff member: {{StaffName}} {{StaffCode}} {{Designation}} {{Department}} {{SchoolName}} {{DateOfJoining}} '
      + '{{ReportingTo}} {{MonthlySalary}} {{PayScale}} {{ProbationMonths}} {{LetterDate}}. Use **text** for bold. Terms: one per line starting with "- ". '
      + 'Generate the PDF letter from Staff Profile → Joining letter.',
    defaults: { isActive: true, isDefault: false, letterType: 'JoiningLetter', signatoryTitle: 'Principal' },
    fields: [
      { name: 'templateName', label: 'Template name', required: true, maxLength: 100, unique: true },
      { name: 'subject', label: 'Subject line', required: true, maxLength: 200, wide: true },
      { name: 'body', label: 'Letter text', type: 'textarea', required: true, maxLength: 8000, wide: true, rows: 10, list: false },
      { name: 'terms', label: 'Terms and conditions', type: 'textarea', maxLength: 8000, wide: true, rows: 6, list: false },
      { name: 'signatoryName', label: 'Signed by (name)', maxLength: 100 },
      { name: 'signatoryTitle', label: 'Signatory title', maxLength: 100 },
      { name: 'isDefault', label: 'Default template', type: 'checkbox' },
      { name: 'isActive', label: 'Active', type: 'checkbox' },
    ],
  },
};

const pages = Object.fromEntries(Object.entries(masterConfigs).map(([code, cfg]) => {
  const Page = (props) => <MasterPage config={{ ...cfg, screen: code }} {...props} />;
  return [code, Page];
}));

/** ScreenCode -> page. Screens not listed here show the "coming soon" page. */
export const screenComponents = {
  DASHBOARD: Dashboard,
  USERS: Users,
  SCREEN_RIGHTS: ScreenRights,
  SCHOOL_PROFILE: SchoolProfile,
  ...pages,
  TIMETABLE: Timetable,
  ALT_TIMETABLE: AltTimetable,
  ATTENDANCE: Attendance,
  STUDENT_ADMISSION: Admission,
  STUDENT_ADMISSION_BULK: BulkAdmit,
  STUDENT_QUICK_ADMISSION: QuickAdmission,
  STUDENT_ADMISSION_CHECKLIST: AdmissionChecklist,
  STUDENT_RECORD: StudentRecords,
  STAFF: Staff,
  ELECTIVE_ALLOCATION: ElectiveAllocation,
  STUDENT_ELECTIVE: StudentElectives,
  LESSON_PLAN: LessonPlan,
  HOMEWORK: Homework,
  HOMEWORK_SUBMISSION: HomeworkSubmission,
  ASSIGNMENT: (props) => <Assignments config={{ ...masterConfigs.ASSIGNMENT, screen: 'ASSIGNMENT' }} {...props} />,
  CALENDAR: Calendar,
  MARK_ENTRY: MarkEntry,
  MARK_VERIFY: MarkVerify,
  GRADE_CARD: GradeCard,
  CLASS_PROMOTION: (props) => <StudentMovement mode="promotion" {...props} />,
  CLASS_DEMOTION: (props) => <StudentMovement mode="demotion" {...props} />,
  STUDENT_DISCONTINUE: (props) => <StudentMovement mode="discontinue" {...props} />,
  TRANSFER_CERTIFICATE: TransferCertificate,
  PREVIOUS_SCHOOL: PreviousSchool,
  MY_PROFILE: MyProfile,
  STUDENT_DOCUMENT: StudentDocuments,
  USAGE_REPORT: UsageReport,
  SUGGESTION: Suggestions,
  ROLL_NUMBER: RollNumbers,
  ID_CARD: IdCards,
  LEAVE: LeaveRequest,
  LEAVE_APPROVAL: LeaveApproval,
  STAFF_ATTENDANCE: StaffAttendance,
  STAFF_PROFILE: StaffProfile,
  STUDENT_LEAVE: StudentLeave,
  CERTIFICATE: Certificates,
  CLASS_TEACHER: ClassTeachers,
  MARK_SCHEME: MarkScheme,
  STAFF_PASSWORD: StaffPasswords,
  STAFF_ROLE: StaffRoles,
  API_MONITOR: ApiMonitor,
  IP_CONTROL: IpControl,
  ACCESS_LOG: AccessLog,
  ASK_AI: AskAI,
  TRANSPORT_DASHBOARD: TransportDashboard,
  TRANSPORT_STUDENT: StudentTransport,
  TRANSPORT_SCHEDULE: RouteSchedule,
  TRANSPORT_FUEL: FuelLog,
  TRANSPORT_EXPENSE: VehicleExpenses,
  TRANSPORT_COST: VehicleCost,
  TRANSPORT_DRIVER_ATTENDANCE: DriverAttendance,
  TRANSPORT_DRIVER_LEAVE: DriverLeave,
  TRANSPORT_LEAVE_APPROVAL: DriverLeaveApproval,
  TRANSPORT_LIVE_MAP: LiveTracking,
  TRANSPORT_GPS_SETUP: GpsSetup,
  TRANSPORT_MY_TRIP: MyTrip,
  TRANSPORT_INCIDENT: IncidentRegister,
  TRANSPORT_ROUTE_REQUEST: RouteChangeRequests,
  MY_TRANSPORT: MyTransport,
  MY_ALERTS: MyAlerts,
  MY_FEES: MyFees,
  MY_EXAM_SEAT: MyExamSeat,
  EXAM_ROOM_LAYOUT: ExamRoomLayout,
  EXAM_SEATING: SeatingAllocation,
  EXAM_SEATING_REPORTS: SeatingReports,
  STAFF_QR_GATE: QrGate,
  STAFF_QR_SCAN: QrScan,
  SPECIAL_CLASS: SpecialClasses,
  TIMETABLE_FINALIZE: TimetableFinalize,
  CERT_DESIGNER: CertificateDesigner,
  LETTER_TEMPLATE: JoiningLetterDesigner,   // the designer replaces the plain master form (masterConfigs.LETTER_TEMPLATE)
  MEDICAL_REGISTER: MedicalRegister,
  EXAM_REPORTS: ExamReports,
  HOSTEL_PARENT_ALERT: ParentAlerts,
  HOSTEL_DASHBOARD: HostelDashboard,
  HOSTEL_ALLOCATION: HostelAllocation,
  HOSTEL_STUDENTS: HostelStudents,
  HOSTEL_BEDS: BedAvailability,
  HOSTEL_STAFF_ATTENDANCE: HostelStaffAttendance,
  HOSTEL_WARDEN_LEAVE: WardenLeave,
  HOSTEL_LEAVE_APPROVAL: WardenLeaveApproval,
  HOSTEL_DUTY: DutyRoster,
  HOSTEL_WARDEN_ADMIN: WardenAdmins,
  HOSTEL_ATTENDANCE: HostelStudentAttendance,
  HOSTEL_STUDENT_LEAVE: StudentHostelLeave,
  HOSTEL_GATE: HostelGate,
  HOSTEL_VISITOR: HostelVisitors,
  HOSTEL_MAINTENANCE: HostelMaintenance,
  HOSTEL_REPORTS: HostelReports,
  OTP_SECURITY: OtpSecurity,
  FEE_DASHBOARD: FeeDashboard,
  FEE_YEAR: FinancialYears,
  FEE_HEAD: FeeHeads,
  FEE_STRUCTURE: FeeStructure,
  FEE_COUNTER: CashCounters,
  FEE_DEMAND: FeeDemands,
  FEE_COLLECTION: FeeCollection,
  FEE_SESSION: CounterSession,
  FEE_RECEIPTS: FeeReceipts,
  FEE_REPORTS: FeeReports,
  FEE_OUTSTANDING: FeeOutstanding,
  FEE_FINE: FineManagement,
  FEE_SCHOLARSHIP: Scholarships,
  FEE_SCHOLARSHIP_APPROVE: ScholarshipApproval,
  FEE_DUE_REPORTS: DueReports,
  FEE_SERVICE_RATES: ServiceFees,
  FEE_SERVICE_STATUS: ServiceFeeStatus,
  FEE_ADVANCE_REFUND: AdvanceRefunds,
  FEE_CHEQUE_BOUNCE: ChequeBounce,
  FEE_ONLINE_PAYMENTS: OnlinePayments,
  FEE_CARRY_FORWARD: CarryForward,
};
