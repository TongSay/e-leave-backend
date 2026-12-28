import { divisions } from "./departments";
import { dictionary } from "./dictionary";
import {
  Module,
  Controller,
  Get,
  Post,
  Body,
  Query,
  Patch,
  Delete,
  Param,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import {
  IsString,
  ArrayUnique,
  ArrayMaxSize,
  IsBoolean,
  IsEmail,
  IsOptional,
  IsNumber,
  Min,
  Max,
  MinLength,
  MaxLength,
  IsArray,
  ArrayNotEmpty,
  IsIn,
  Matches,
} from "class-validator";
import { ApiProperty as Field, ApiPropertyOptional as Opt } from "@nestjs/swagger";
import {
  Actor,
  Db,
  isSystemAdministrator,
  check,
  permit,
  safe,
  reportsTo,
  time,
  validDay,
  hash,
} from "./database";
import { Me, secured } from "./auth";
import { isPlatformAdmin } from "./platform";
class Policy {
  @Opt() @IsOptional() @IsString() division?: string;
  @Opt() @IsOptional() @IsBoolean() monthly?: boolean;
  @Opt() @IsOptional() @IsNumber() @Min(0) @Max(366) carry?: number;
  @Opt()
  @IsOptional()
  @IsIn([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  expiry?: number;
  @Field() @IsString() @MinLength(2) name!: string;
  @Field() @IsNumber() @Min(0) @Max(366) days!: number;
  @Field()
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  steps!: string[];
  @Opt() @IsOptional() @IsString() department?: string;
  @Opt() @IsOptional() @IsString() group?: string;
}
class Employee {
  @Opt() @IsOptional() @IsString() division?: string;
  @Opt() @IsOptional() @IsString() branch?: string;
  @Opt() @IsOptional() @IsString() team?: string;
  @Opt() @IsOptional() @IsString() regional?: string;
  @Field() @IsString() @MinLength(2) name!: string;
  @Field() @IsEmail() email!: string;
  @Opt() @IsOptional() @IsString() @MaxLength(64) role?: string;
  @Opt({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @ArrayMaxSize(64)
  @IsString({ each: true })
  roles?: string[];
  @Field() @IsString() department!: string;
  @Field() @IsString() position!: string;
  @Field() @IsBoolean() active!: boolean;
  @Opt() @IsOptional() @IsString() manager?: string;
  @Opt() @IsOptional() @IsString() group?: string;
  @Opt()
  @IsOptional()
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password?: string;
}
class Org {
  @Field() @IsString() site!: string;
  @Field() @IsString() terminal!: string;
  @Field() @Matches(time) start!: string;
  @Field() @Matches(time) end!: string;
  @Field()
  @IsArray()
  @ArrayNotEmpty()
  @IsIn([0, 1, 2, 3, 4, 5, 6], { each: true })
  days!: number[];
  @Field() @IsArray() @IsString({ each: true }) holidays!: string[];
}
@secured()
@Controller()
class Workspace {
  constructor(private db: Db) {}
  @Get("dictionary") dictionary(@Me() a: Actor) {
    permit(a.rights.includes("admin"));
    return dictionary();
  }
  @Get("queue") queue(@Me() a: Actor) {
    permit(a.rights.includes("admin"));
    return this.db
      .m("requests")
      .find({ org: a.org, status: "Pending" }, "employee start steps step assignee");
  }
  @Get("dashboard") async home(@Me() a: Actor) {
    const org = await this.db
      .m("organizations")
      .findById(a.org, isSystemAdministrator(a) ? undefined : "-regions -divisions");
    const catalog = await this.db
      .m("roles")
      .find({ org: a.org }, "name rights")
      .sort({ createdAt: 1 });
    const notifications = await this.db
      .m("notifications")
      .find({ user: a._id })
      .sort({ createdAt: -1 })
      .limit(80);
    return {
      me: a,
      org,
      notifications,
      roles: catalog.map((r) => r.name),
      reviewers: catalog.filter((r) => r.rights.includes("review")).map((r) => r.name),
      platformAdmin: isPlatformAdmin(a),
    };
  }
  @Post("notifications/read") read(@Me() a: Actor) {
    return this.db.m("notifications").updateMany({ user: a._id }, { read: true });
  }
  @Post("notifications/preferences") prefs(@Me() a: Actor, @Body("mute") mute: boolean) {
    check(typeof mute === "boolean");
    return this.db.m("employees").updateOne({ _id: a._id }, { mute });
  }
  @Get("employees") users(@Me() a: Actor) {
    permit(a.rights.includes("admin") || a.rights.includes("review"));
    return this.db
      .m("employees")
      .find(
        { org: a.org, archivedAt: null, ...(a.rights.includes("admin") ? {} : { active: true }) },
        a.rights.includes("admin") ? safe : "name role roles department",
      )
      .sort({ name: 1 });
  }
  @Post("employees") create(@Me() a: Actor, @Body() b: Employee) {
    return this.saveEmployee(a, b);
  }
  @Patch("employees/:id") editEmployee(
    @Me() a: Actor,
    @Param("id") id: string,
    @Body() b: Employee,
  ) {
    return this.saveEmployee(a, b, id);
  }
  private async guardAssignments(org: string, id: string, active: boolean, roles: string[]) {
    const managerRoles = new Set(Object.values(reportsTo));
    if (
      (!active || !roles.some((role) => managerRoles.has(role))) &&
      (await this.db.m("employees").exists({ org, manager: id, archivedAt: null }))
    )
      throw new ConflictException("Reassign direct reports first");
    const tasks = await this.db
      .m("requests")
      .find({ org, status: "Pending", assignee: id }, "steps step");
    if (tasks.some((r) => !active || !roles.includes(r.steps[r.step])))
      throw new ConflictException("Reassign pending approvals first");
  }
  @Delete("employees/:id") removeEmployee(@Me() a: Actor, @Param("id") id: string) {
    permit(a.rights.includes("admin") && id !== a._id);
    const org = a.org;
    return this.db.tx(async () => {
      await this.db.lockDirectory(org);
      await this.guardAssignments(org, id, false, []);
      if (await this.db.m("requests").exists({ org, user: id, status: "Pending" }))
        throw new ConflictException("Resolve pending requests first");
      const removed = await this.db.m("employees").updateOne(
        { _id: id, org, archivedAt: null },
        {
          $set: { active: false, archivedAt: new Date() },
          $inc: { version: 1 },
          $unset: { manager: 1 },
        },
      );
      if (!removed.matchedCount) throw new NotFoundException("Employee not found");
      await this.db.m("refresh_tokens").deleteMany({ user: id });
      await this.db.log(a, "Delete employee", id);
      return { ok: true };
    });
  }
  private async saveEmployee(a: Actor, b: Employee, id?: string) {
    permit(a.rights.includes("admin") && id !== a._id);
    const org = a.org,
      email = b.email.toLowerCase(),
      name = b.name.trim(),
      position = b.position.trim();
    const roles = b.roles ?? (b.role ? [b.role] : []);
    check(roles.length && (!b.role || roles.includes(b.role)), "Select at least one role");
    check(name.length >= 2 && position.length > 0, "Invalid input");
    check(id || b.password, "Password required");
    // Maintain the legacy display field and the protected administrator checks.
    const role = roles.includes("System Administrator") ? "System Administrator" : roles[0];
    const fields: any = {
      ...b,
      name,
      position,
      email,
      org,
      role,
      roles,
      manager: b.manager || "",
    };
    delete fields.password;
    if (b.password) fields.password = await hash(b.password);
    return this.db.tx(async () => {
      const regions = await this.db.lockDirectory(org);
      const people = this.db.m("employees");
      if (id) {
        if (!(await people.exists({ org, _id: id, archivedAt: null })))
          throw new NotFoundException("Employee not found");
        await this.guardAssignments(org, id, b.active, roles);
      }
      if (await people.exists({ email, ...(id ? { _id: { $ne: id } } : {}) }))
        throw new ConflictException("Email already in use");
      check(
        (await this.db.m("roles").countDocuments({ org, name: { $in: roles } })) === roles.length,
        "Role not found",
      );
      const reportingRole = roles.includes("CEO")
        ? "CEO"
        : ["Division Head", "Department Head", "Unit Manager", "Employee"].find((r) =>
            roles.includes(r),
          );
      let expectedManager = reportingRole ? reportsTo[reportingRole] : undefined;
      check(!expectedManager || !!b.manager, `Select a ${expectedManager}`);
      if (reportingRole === "CEO") check(!b.manager, "CEO is the top-level role");
      if (b.manager) {
        let managerId: string | undefined = b.manager;
        const seen = new Set(id ? [id] : []);
        while (managerId) {
          check(!seen.has(managerId), "Invalid reporting hierarchy");
          seen.add(managerId);
          const manager: any = await people.findOne(
            { org, _id: managerId, active: true },
            "manager role roles",
          );
          check(manager, "Manager must be active in this organization");
          const managerRoles = manager.roles?.length ? manager.roles : [manager.role];
          check(
            !expectedManager || managerRoles.includes(expectedManager),
            `Select a ${expectedManager} as manager`,
          );
          const managerReportingRole = managerRoles.includes("CEO")
            ? "CEO"
            : ["Division Head", "Department Head", "Unit Manager", "Employee"].find((r) =>
                managerRoles.includes(r),
              );
          expectedManager = managerReportingRole ? reportsTo[managerReportingRole] : undefined;
          managerId = manager.manager;
        }
      }
      if (regions.length || b.regional || b.branch) {
        const region = regions.find((r) => r.name === b.regional);
        check(
          region && (b.branch === "*" || (!!b.branch && region.branches.includes(b.branch))),
          "Choose a valid region and branch",
        );
      }
      const units = await divisions(this.db, org);
      const unit = units.find((d) => d.departments.includes(b.department));
      check(
        unit && (!b.division || b.division === unit.name),
        "Choose a valid division and department",
      );
      fields.division = unit.name;
      const u = id
        ? await people.findOneAndUpdate(
            { _id: id, org, archivedAt: null },
            { $set: fields, $inc: { version: 1 } },
            { returnDocument: "after", runValidators: true },
          )
        : await this.db.add("employees", fields);
      await this.db.m("refresh_tokens").deleteMany({ user: u._id });
      await this.db.log(a, id ? "Edit employee" : "Add employee", u._id, roles.join(", "));
      return { ok: true, _id: u._id };
    });
  }
  @Post("organization") async org(@Me() a: Actor, @Body() b: Org) {
    permit(a.rights.includes("admin"));
    check(b.start < b.end && b.holidays.every(validDay));
    return this.db.tx(async () => {
      await this.db.log(a, "Organization");
      return this.db
        .m("organizations")
        .updateOne({ _id: a.org }, { $set: { ...b } }, { runValidators: true });
    });
  }
  @Get("policies") policies(@Me() a: Actor) {
    permit(a.rights.includes("policy"));
    return this.db.m("leave_policies").find({ org: a.org });
  }
  @Post("policies") async policy(@Me() a: Actor, @Body() b: Policy) {
    permit(a.rights.includes("policy"));
    const q = {
      org: a.org,
      name: b.name,
      division: b.division || "",
      department: b.department || "",
      group: b.group || "",
    };
    return this.db.tx(async () => {
      await this.db.lockDirectory(a.org);
      if (q.division || q.department) {
        const units = await divisions(this.db, a.org);
        check(
          units.some(
            (d) =>
              (!q.division || q.division === d.name) &&
              (!q.department || d.departments.includes(q.department)),
          ),
          "Choose a valid division and department",
        );
      }
      check(
        new Set(b.steps).size === b.steps.length &&
          (await this.db.m("roles").countDocuments({
            org: a.org,
            rights: "review",
            name: { $in: b.steps },
          })) === b.steps.length,
      );
      await this.db.log(a, "Policy", undefined, b.name);
      return this.db
        .m("leave_policies")
        .findOneAndUpdate(
          q,
          { $set: { ...b, ...q } },
          { upsert: true, runValidators: true, returnDocument: "after" },
        );
    });
  }
  @Get("audit") audit(@Me() a: Actor, @Query("page") page = "1") {
    permit(a.rights.includes("audit"));
    check(/^\d{1,5}$/.test(page) && +page > 0);
    return this.db
      .m("audit_logs")
      .find({ org: a.org })
      .sort({ createdAt: -1 })
      .skip((+page - 1) * 100)
      .limit(100);
  }
  @Get("reports") async reports(@Me() a: Actor) {
    permit(a.rights.includes("reports") || a.rights.includes("department"));
    const match: any = { org: a.org };
    if (!a.rights.includes("reports")) match.department = a.department;
    const people = await this.db.m("employees").find(match, "name department");
    const q = { org: a.org, user: { $in: people.map((p) => p._id) } };
    const totals = await this.db
      .m("requests")
      .aggregate([
        { $match: { ...q, status: "Approved" } },
        { $group: { _id: "$user", days: { $sum: "$units" } } },
      ]);
    const scans = await this.db
      .m("attendance_events")
      .aggregate([
        { $match: { ...q, action: "In" } },
        { $group: { _id: "$user", visits: { $sum: 1 } } },
      ]);
    return people.map((p) => ({
      name: p.name,
      department: p.department,
      days: totals.find((t) => t._id === p._id)?.days || 0,
      visits: scans.find((t) => t._id === p._id)?.visits || 0,
    }));
  }
}
@Module({ controllers: [Workspace] })
export class WorkspaceModule {}
