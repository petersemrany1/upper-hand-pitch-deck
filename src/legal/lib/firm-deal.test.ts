import {describe,expect,test} from "bun:test";
import {crmInstant,dealMeeting,dealTime,meetingLabel,wallTime} from "./firm-deal";
describe("firm deal appointments",()=>{
  const legacy="2026-11-06T04:30:00Z";
  const booked="2026-11-30T00:00:00.000Z";
  test("rescheduling uses the agreed QLD time on both the board and record",()=>{
    expect(crmInstant("2026-11-30T10:00","Australia/Brisbane")).toBe(booked);
    expect(wallTime(booked,"Australia/Sydney")).toBe("2026-11-30T11:00");
    const meeting=dealMeeting({calendly_start_at:legacy,crm_meeting_state:"scheduled",crm_meeting_at:booked,crm_meeting_zone:"Australia/Brisbane"})!;
    expect(meeting.at).toBe(booked);
    expect(meetingLabel(meeting,Date.parse("2026-11-29"))).toBe("Next meeting");
    expect(dealTime(meeting.at,meeting.zone)).toContain("Brisbane");
  });
  test("past, cancelled and completed meetings never show as upcoming",()=>{
    expect(meetingLabel(dealMeeting({calendly_start_at:legacy})!,Date.parse(booked))).toBe("Past meeting");
    for(const s of ["cancelled","completed"] as const) expect(meetingLabel(dealMeeting({crm_meeting_state:s,crm_meeting_at:booked})!)).not.toBe("Next meeting");
    expect(dealMeeting({})).toBeNull();
  });
  test("rejects a nonexistent daylight-saving wall time",()=>{
    expect(()=>crmInstant("2026-10-04T02:30","Australia/Sydney")).toThrow();
  });
});
