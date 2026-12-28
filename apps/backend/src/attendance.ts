import { Controller, Module, Post, Body, Get, Injectable, ConflictException } from "@nestjs/common";
import { IsIn, IsUUID, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Me, secured } from "./auth";
import {
  Actor,
  Db,
  check,
  isSystemAdministrator,
  memberships,
  permit,
  local,
  day,
} from "./database";
class Scan {
  @ApiProperty() @IsUUID() challenge!: string;
  @ApiProperty() @IsUUID() key!: string;
  @ApiProperty() @IsIn(["In", "Out"]) action!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(3) @MaxLength(300) reason?: string;
}
class TerminalQr {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(100) region!: string;
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(100) branch!: string;
}
@Injectable()
export class Attendance {
  constructor(private db: Db) {}
  async scan(a: Actor, b: Scan) {
    return this.db.tx(async () => {
      const org = a.org,
        user = a._id;
      const events = this.db.m("attendance_events");
      const reason = b.reason?.normalize("NFC").trim().replace(/\s+/gu, " ");
      check(!b.reason || (!!reason && !/[\p{Cc}]/u.test(reason)), "Enter a valid reason");
      await this.db.m("employees").updateOne({ _id: user }, { $inc: { __v: 1 } });
      const prev = await events.findOne({ user, key: b.key });
      if (prev) {
        check(
          prev.challenge === b.challenge &&
            prev.action === b.action &&
            (prev.reason || "") === (reason || ""),
          "Key mismatch",
        );
        return prev;
      }
      const organization = (await this.db.m("organizations").findById(org)) as any;
      if (!organization || organization.active === false || organization.deletedAt)
        throw new ConflictException("Organization is disabled");
      const challenge = await this.db.m("attendance_qr_challenges").findOne({
        _id: b.challenge,
        org,
        expires: { $gt: new Date() },
      });
      check(challenge, "Invalid or replaced QR");
      check(
        a.regional === challenge.region && (a.branch === challenge.branch || a.branch === "*"),
        "This terminal is for another branch",
      );
      const { site, start } = organization,
        terminal = challenge.branch,
        region = challenge.region,
        branch = challenge.branch;
      const stamp = local(),
        today = stamp.slice(0, 10),
        at = stamp.slice(11, 16),
        late = b.action === "In" && at > start;
      check(!late || !!reason, "Please provide a reason for late check-in");
      const list = await events.find({ user, day: today });
      check(
        !(await events.exists({ user, challenge: b.challenge, action: b.action })),
        "QR already used for this action",
      );
      check(
        b.action === "In" ? !list.length : list.length === 1 && list[0].action === "In",
        "Already recorded or missing check-in",
      );
      const entry = await this.db.add("attendance_events", {
        org,
        user,
        day: today,
        at,
        challenge: b.challenge,
        key: b.key,
        action: b.action,
        reason,
        site,
        terminal,
        region,
        branch,
      });
      await this.db.log(a, b.action, entry._id);
      const roles = memberships(a);
      const recipientRole = roles.includes("Unit Manager")
        ? "Department Head"
        : roles.includes("Employee")
          ? "Unit Manager"
          : undefined;
      if (recipientRole && a.manager) {
        const manager = await this.db
          .m("employees")
          .findOne({ _id: a.manager, org, active: true })
          .lean<any>();
        if (manager && memberships(manager).includes(recipientRole))
          await this.db.notify(
            org,
            manager._id,
            `${a.name} · Attendance ${b.action} · ${today} ${at} · ${branch}`,
          );
      }
      const summary = (await this.history(a, 1))[0];
      if (["Late", "Early departure"].includes(summary.state))
        await this.db.notify(org, user, `${today} · ${summary.state}`);
      return entry;
    });
  }
  async history(a: Actor, count = 31) {
    const org = a.org,
      user = a._id,
      o = (await this.db.m("organizations").findById(org)) as any;
    const from = new Date(Date.parse(day()) - (count - 1) * 86400000).toISOString().slice(0, 10);
    const rows = await this.db.m("attendance_events").find({ user, day: { $gte: from } });
    const leaves = await this.db
      .m("requests")
      .find({ user, status: "Approved", end: { $gte: from } });
    const days = [];
    for (let i = 0; i < count; i++) {
      const d = new Date(Date.parse(day()) - i * 86400000),
        date = d.toISOString().slice(0, 10),
        matched = leaves.filter((r) => r.start <= date && r.end >= date),
        fix = matched.find((r) => !r.units),
        leave = matched.find((r) => r.units),
        shift = rows.filter((e) => e.day === date),
        checkIn = shift.find((e) => e.action === "In"),
        start = fix?.clockIn || checkIn?.at,
        end = fix?.clockOut || shift.find((e) => e.action === "Out")?.at,
        off = !o.days.includes(d.getUTCDay()) || o.holidays.includes(date);
      const state =
        leave?.period === "Full day"
          ? "On leave"
          : !start
            ? off
              ? "Day off"
              : i || local().slice(11, 16) > o.end
                ? "Missing check-in"
                : "Not checked in"
            : !end && i
              ? "Missing check-out"
              : end && end < o.end
                ? "Early departure"
                : start > o.start
                  ? "Late"
                  : end
                    ? "Completed"
                    : "Checked in";
      days.push({
        date,
        start,
        end,
        state,
        corrected: !!fix,
        leave: leave?.kind,
        reason: checkIn?.reason,
      });
    }
    return days;
  }
}
@secured()
@Controller("attendance")
class Clock {
  constructor(
    private db: Db,
    private service: Attendance,
  ) {}
  @Post("qr") async qr(@Me() a: Actor, @Body() b: TerminalQr) {
    permit(isSystemAdministrator(a));
    const organization = (await this.db.m("organizations").findById(a.org)) as any;
    if (!organization || organization.active === false || organization.deletedAt)
      throw new ConflictException("Organization is disabled");
    const region = organization.regions?.find((row: any) => row.name === b.region);
    check(region?.branches?.includes(b.branch), "Choose a valid branch");
    return this.db.tx(async () => {
      await this.db.m("attendance_qr_challenges").deleteMany({
        org: a.org,
        region: b.region,
        branch: b.branch,
      });
      return this.db.add("attendance_qr_challenges", {
        org: a.org,
        site: organization.site,
        terminal: b.branch,
        region: b.region,
        branch: b.branch,
        expires: new Date("9999-12-31T23:59:59.999Z"),
      });
    });
  }
  @Post("scan") scan(@Me() a: Actor, @Body() b: Scan) {
    return this.service.scan(a, b);
  }
  @Get() history(@Me() a: Actor) {
    return this.service.history(a);
  }
}
@Module({ providers: [Attendance], controllers: [Clock] })
export class AttendanceModule {}
