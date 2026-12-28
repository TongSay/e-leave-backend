import { sanitizeImage } from "./files";
import {
  Controller,
  Get,
  Post,
  Body,
  Module,
  Param,
  Injectable,
  ConflictException,
} from "@nestjs/common";
import {
  IsString,
  IsOptional,
  MaxLength,
  MinLength,
  IsIn,
  IsUUID,
  IsArray,
  ArrayMinSize,
  ArrayMaxSize,
} from "class-validator";
import { ApiProperty as Field, ApiPropertyOptional as Opt } from "@nestjs/swagger";
import { Actor, Db, check, permit, day, time, validDay, memberships } from "./database";
import { Me, secured } from "./auth";
class Application {
  @Opt() @IsOptional() @IsString() @MaxLength(1500000) image?: string;
  @Field() @IsUUID() key!: string;
  @Field() @IsString() policy!: string;
  @Field() @IsString() start!: string;
  @Field() @IsString() end!: string;
  @Opt()
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(366)
  @IsString({ each: true })
  dates?: string[];
  @Field() @IsString() @MinLength(2) @MaxLength(450) note!: string;
  @Field()
  @IsIn(["Full day", "Half day", "Hourly", "Correction"])
  period!: string;
  @Opt() @IsOptional() @IsString() clockIn?: string;
  @Opt() @IsOptional() @IsString() clockOut?: string;
}
class Decision {
  @Field()
  @IsIn(["Approve", "Reject", "Return", "Cancel", "Withdraw", "Delegate", "Reassign", "Escalate"])
  action!: string;
  @Opt() @IsOptional() @IsString() @MaxLength(400) note?: string;
  @Opt() @IsOptional() @IsString() target?: string;
}
const mins = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const leaveApprovalSteps = (requester: Actor, configured: string[]) => {
  const roles = memberships(requester);
  if (roles.includes("HR Department Head")) return ["CEO"];
  if (roles.includes("Department Head")) return ["HR Department Head", "CEO"];
  if (roles.includes("Unit Manager")) return ["Department Head", "HR Department Head"];
  if (roles.includes("Employee")) return ["Unit Manager", "Department Head", "HR Department Head"];
  return configured;
};
const workDates = (start: string, end: string, o: any) => {
  const dates: string[] = [];
  for (
    let dt = new Date(`${start}T00:00:00Z`);
    dt <= new Date(`${end}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + 1)
  ) {
    const date = dt.toISOString().slice(0, 10);
    if (o.days.includes(dt.getUTCDay()) && !o.holidays.includes(date)) dates.push(date);
  }
  return dates;
};
export function units(b: Application, o: any) {
  check(
    validDay(b.start) &&
      validDay(b.end) &&
      b.start <= b.end &&
      b.start.slice(0, 4) === b.end.slice(0, 4),
    "Check dates within one year",
  );
  if (b.period !== "Full day") check(b.start === b.end && !b.dates, "Select one date");
  let selectedDates: string[] | undefined;
  if (b.dates) {
    check(b.period === "Full day", "Multiple dates are for full-day leave only");
    selectedDates = [...new Set(b.dates)].sort();
    check(
      selectedDates.length === b.dates.length &&
        selectedDates.every((date) => validDay(date) && date.slice(0, 4) === b.start.slice(0, 4)) &&
        selectedDates[0] === b.start &&
        selectedDates.at(-1) === b.end,
      "Check selected dates",
    );
    const working = new Set(workDates(b.start, b.end, o));
    check(
      selectedDates.every((date) => working.has(date)),
      "Select working days only",
    );
  }
  if (["Hourly", "Correction"].includes(b.period)) {
    check(
      b.clockIn &&
        b.clockOut &&
        time.test(b.clockIn) &&
        time.test(b.clockOut) &&
        b.clockIn < b.clockOut,
      "Check times",
    );
    if (b.period === "Correction") {
      check(b.start <= day());
      return 0;
    }
    check(b.clockIn >= o.start && b.clockOut <= o.end, "Outside shift");
  }
  const n = selectedDates?.length ?? workDates(b.start, b.end, o).length;
  check(n, "No working days");
  return b.period === "Hourly"
    ? Math.ceil(((mins(b.clockOut!) - mins(b.clockIn!)) / (mins(o.end) - mins(o.start))) * 10000) /
        10000
    : b.period === "Half day"
      ? 0.5
      : n;
}
@Injectable()
export class Workflow {
  constructor(private db: Db) {}
  async route(r: any) {
    const requester = await this.db.m("employees").findById(r.user);
    const role = r.steps[r.step];
    const q: any = {
      org: r.org,
      active: true,
      $or: [{ role }, { roles: role }],
    };
    if (role === "Unit Manager") {
      // Employee requests go to the Unit Manager explicitly assigned to the requester.
      q._id = requester.manager || "";
    } else if (role === "Department Head") {
      const requesterRoles = memberships(requester);
      if (requesterRoles.includes("Unit Manager")) {
        // A Unit Manager's assigned manager is the Department Head.
        q._id = requester.manager || "";
      } else if (requesterRoles.includes("Employee")) {
        const unitManager = requester.manager
          ? await this.db.m("employees").findOne({
              _id: requester.manager,
              org: r.org,
              active: true,
            })
          : null;
        // Continue one link up the employee's reporting line, not to any head
        // who happens to share the employee's department.
        q._id = unitManager?.manager || "";
      } else {
        // Keep configured workflows for roles outside the standard hierarchy.
        q.department = requester.department;
      }
    }
    const next = await this.db.m("employees").find(q).sort({ _id: 1 });
    const actor = next.find((x) => x._id !== r.user && x._id !== r.previous);
    check(actor, `No eligible ${role}`);
    const permissions = await this.db.m("roles").findOne({ org: r.org, name: role });
    check(permissions?.rights.includes("review"), "Reviewer not authorized");
    r.assignee = actor._id;
    await this.db.notify(r.org, r.assignee, `${requester.name} · ${r.kind} · ${r.start}`);
  }
  async submit(a: Actor, b: Application) {
    const { image, ...input } = b;
    const file = image ? await sanitizeImage(image) : null;
    return this.db.tx(async () => {
      const org = a.org,
        user = a._id;
      const existing = await this.db.m("requests").findOne({ user, key: b.key });
      if (existing) return existing;
      // Keep the reviewer snapshot consistent with concurrent role edits.
      await this.db.lockDirectory(org);
      const organization = await this.db.m("organizations").findById(org);
      if (!organization || organization.active === false || organization.deletedAt)
        throw new ConflictException("Organization is disabled");
      // Serialize balance reservations and date checks for this employee.
      await this.db.m("employees").updateOne({ _id: user }, { $inc: { __v: 1 } });
      const o = await this.db.m("organizations").findById(org);
      const amount = units(b, o);
      const p = (await this.db.policies(a)).find((x) => x._id === b.policy);
      const year = +b.start.slice(0, 4);
      if (amount) {
        check(p, "Policy unavailable");
        check(year === +day().slice(0, 4), "Select current year");
        check(
          p.name.trim().toLowerCase() === "sick leave" || b.start >= day(),
          "Only Sick Leave can be backdated",
        );
        check((await this.db.reconcile(a, p)).left >= amount - 1e-8, "Insufficient balance");
      }
      const overlapping = await this.db.m("requests").find({
        user,
        status: { $in: ["Pending", "Approved"] },
        start: { $lte: b.end },
        end: { $gte: b.start },
        units: amount ? { $gt: 0 } : 0,
      });
      if (amount) {
        const requested = new Set(b.dates || workDates(b.start, b.end, o));
        check(
          !overlapping.some((r: any) => {
            const prior = r.dates?.length ? r.dates : workDates(r.start, r.end, o);
            return prior.some((date: string) => requested.has(date));
          }),
          "Overlapping request",
        );
      } else {
        check(!overlapping.length, "Overlapping request");
      }
      const r = new (this.db.m("requests"))({
        ...input,
        attached: !!file,
        note: b.note.trim(),
        employee: a.name,
        department: a.department,
        org,
        user,
        units: amount,
        kind: amount ? p.name : "Correction",
        policy: amount ? p._id : undefined,
        steps: amount ? leaveApprovalSteps(a, p.steps) : o.correction,
        step: 0,
        status: "Pending",
      });
      await this.route(r);
      await r.save();
      if (file)
        await this.db.add("leave_attachments", {
          org,
          user,
          request: r._id,
          content: file,
          mediaType: "image/jpeg",
        });
      if (amount)
        await this.db.add("leave_balance_transactions", {
          org,
          user,
          policy: p._id,
          delta: -amount,
          year,
          reason: "Reserve",
          request: r._id,
        });
      await this.db.log(a, "Submit", r._id);
      await this.db.notify(org, user, `${r.kind} · ${r.start} · Pending`);
      return r;
    });
  }
  async act(a: Actor, id: string, b: Decision) {
    return this.db.tx(async () => {
      const org = a.org;
      await this.db.lockDirectory(org);
      const r = await this.db.m("requests").findOne({ _id: id, org });
      check(r, "Not found");
      const action = b.action;
      if (action === "Cancel" || action === "Withdraw") {
        permit(r.user === a._id);
        check(
          action === "Cancel" ? r.status === "Approved" && r.start > day() : r.status === "Pending",
        );
        r.status = action === "Cancel" ? "Cancelled" : "Withdrawn";
      } else {
        permit(
          a._id !== r.user &&
            a.rights.includes("review") &&
            (a._id === r.assignee || (action === "Reassign" && a.rights.includes("admin"))),
        );
        check(r.status === "Pending");
        permit(
          action === "Reassign"
            ? a.rights.includes("admin")
            : memberships(a).includes(r.steps[r.step]),
        );
        if (action === "Approve" || action === "Escalate") {
          r.step++;
          if (r.step === r.steps.length) {
            check(action === "Approve", "No next step");
            r.status = "Approved";
          } else {
            r.previous = a._id;
            await this.route(r);
          }
        } else if (action === "Reject" || action === "Return") {
          check(b.note?.trim(), "Reason required");
          r.status = action === "Reject" ? "Rejected" : "Returned";
        } else {
          check(b.target && b.target !== a._id && b.target !== r.user && b.target !== r.assignee);
          const u = await this.db.m("employees").findOne({ _id: b.target, org, active: true });
          const required = r.steps[r.step];
          const role = u && (await this.db.m("roles").findOne({ org, name: required }));
          permit(
            role?.rights.includes("review") &&
              memberships(u).includes(required) &&
              (!["Unit Manager", "Department Head"].includes(required) ||
                u.department === r.department),
          );
          r.assignee = u._id;
          await this.db.notify(org, u._id, `${action} · ${r.kind}`);
        }
      }
      if (r.status !== "Pending") {
        r.assignee = undefined;
        if (r.units && r.status !== "Approved")
          await this.db.add("leave_balance_transactions", {
            org,
            user: r.user,
            policy: r.policy,
            year: +r.start.slice(0, 4),
            delta: r.units,
            reason: action,
            request: id,
          });
      }
      await r.save();
      await this.db.log(a, action, id, [b.note, b.target].filter(Boolean).join(" "));
      await this.db.notify(
        org,
        r.user,
        `${r.kind} · ${r.start} · ${r.status}${b.note ? " · " + b.note : ""}`,
      );
      return r;
    });
  }
}
@secured()
@Controller("requests")
class Requests {
  constructor(
    private w: Workflow,
    private db: Db,
  ) {}
  @Post() submit(@Me() a: Actor, @Body() b: Application) {
    return this.w.submit(a, b);
  }
  @Post(":id/action") act(@Me() a: Actor, @Param("id") id: string, @Body() b: Decision) {
    return this.w.act(a, id, b);
  }
  @Get("balances") async balances(@Me() a: Actor) {
    return this.db.tx(async () => {
      await this.db.m("employees").updateOne({ _id: a._id }, { $inc: { __v: 1 } });
      const result = [];
      for (const p of await this.db.policies(a)) {
        result.push({ ...p, ...(await this.db.reconcile(a, p)) });
      }
      return result;
    });
  }
  @Get("ledger") ledger(@Me() a: Actor) {
    return this.db
      .m("leave_balance_transactions")
      .find({ org: a.org, user: a._id })
      .sort({ createdAt: -1 })
      .limit(200);
  }
  @Get(":id/attachment") async image(@Me() a: Actor, @Param("id") id: string) {
    const r = await this.db.m("requests").findOne({ _id: id, org: a.org });
    permit(
      r &&
        (r.user === a._id ||
          (r.assignee === a._id &&
            a.rights.includes("review") &&
            memberships(a).includes(r.steps[r.step]))),
    );
    const file = await this.db.m("leave_attachments").findOne({ org: a.org, request: id });
    check(file);
    await this.db.log(a, "Attachment read", id);
    return {
      image: "data:image/jpeg;base64," + file.content.toString("base64"),
    };
  }
  @Get() mine(@Me() a: Actor) {
    return this.db
      .m("requests")
      .find({ org: a.org, user: a._id })
      .sort({ createdAt: -1 })
      .limit(200);
  }
  @Get("inbox") inbox(@Me() a: Actor) {
    permit(a.rights.includes("review"));
    return this.db
      .m("requests")
      .find({
        org: a.org,
        assignee: a._id,
        status: "Pending",
        $expr: { $in: [{ $arrayElemAt: ["$steps", "$step"] }, { $literal: memberships(a) }] },
      })
      .sort({ createdAt: 1 });
  }
}
@Module({ providers: [Workflow], controllers: [Requests] })
export class RequestsModule {}
