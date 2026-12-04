import {
  WeekAssignmentDto,
  WeekAvailabilityDto,
  WeekDayDto,
  WeekScheduleResponseDto,
} from './dto/week-schedule-response.dto';
import { WeekMasterShift } from './schedule.types';

const byEmployeeName = (
  a: { employeeName: string },
  b: { employeeName: string },
) => a.employeeName.localeCompare(b.employeeName, 'vi');

type Khung = WeekMasterShift['subShifts'][number];

export class ScheduleMapper {
  static toWeekDto(
    this: void,
    week: Omit<WeekScheduleResponseDto, 'days'>,
    shifts: WeekMasterShift[],
  ): WeekScheduleResponseDto {
    return { ...week, days: shifts.map(ScheduleMapper.toDayDto) };
  }

  static toDayDto(this: void, shift: WeekMasterShift): WeekDayDto {
    return {
      id: shift.id,
      workDate: shift.workDate,
      title: shift.title,
      startTime: shift.startTime,
      endTime: shift.endTime,
      note: shift.note,
      publishedAt: shift.publishedAt,
      isClosed: shift.isClosed,
      subShifts: shift.subShifts.map((khung: Khung) => ({
        id: khung.id,
        title: khung.title,
        type: khung.type,
        startTime: khung.startTime,
        endTime: khung.endTime,
        requiredHeadcount: khung.requiredHeadcount,
        maxAssignments: khung.maxAssignments,
        isClosed: khung.isClosed,
        note: khung.note,
        assignments: khung.assignments
          .map(
            (a): WeekAssignmentDto => ({
              id: a.id,
              employeeId: a.employeeId,
              employeeName: a.employee.fullName,
              availabilityId: a.availabilityId,
              status: a.status,
              plannedStartTime: a.plannedStartTime,
              plannedEndTime: a.plannedEndTime,
              note: a.note,
            }),
          )
          .sort(byEmployeeName),
        availabilities: khung.availabilities
          .map(
            (a): WeekAvailabilityDto => ({
              id: a.id,
              employeeId: a.employeeId,
              employeeName: a.employee.fullName,
              startTime: a.startTime,
              endTime: a.endTime,
              status: a.status,
              note: a.note,
            }),
          )
          .sort(byEmployeeName),
      })),
    };
  }
}
