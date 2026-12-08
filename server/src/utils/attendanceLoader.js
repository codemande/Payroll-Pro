// Loads the leave and absence data payroll needs and turns it into a lookup: (employeeId, "YYYY-MM") -> summary.
import LeaveType from "../models/LeaveType.model.js";
import LeaveRequest from "../models/LeaveRequest.model.js";
import Attendance from "../models/Attendance.model.js";
import { makeAttendanceLookup, monthRange } from "./attendance.js";

// from / to: "YYYY-MM" periods (inclusive).
export const loadAttendanceLookup = async (fromPeriod, toPeriod = fromPeriod) => {
  const from = monthRange(fromPeriod).from;
  const to = monthRange(toPeriod).to;
  const [types, requests, records] = await Promise.all([
    LeaveType.find(),
    LeaveRequest.findApprovedOverlapping(from, to),
    Attendance.findInRange(from, to, { statuses: ["absent"] }), // only absences cost pay
  ]);
  const typeBy = new Map(types.map((t) => [t.id, t]));
  return makeAttendanceLookup({
    leave: requests.map((r) => ({
      employeeId: r.employeeId,
      startDate: r.startDate,
      endDate: r.endDate,
      paid: typeBy.get(r.leaveTypeId)?.isPaid !== false,
    })),
    records,
  });
};
