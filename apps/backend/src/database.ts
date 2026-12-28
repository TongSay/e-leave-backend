import { grant, rollover } from "./benefits";
import {
  Global,
  Injectable,
  Module,
  OnModuleInit,
  BadRequestException,
  ForbiddenException,
} from "@nestjs/common";
import { InjectConnection, MongooseModule } from "@nestjs/mongoose";
import mongoose, { Schema, Connection, Model } from "mongoose";
import { randomUUID, scrypt, randomBytes } from "node:crypto";
import { promisify } from "node:util";
mongoose.set("transactionAsyncLocalStorage", true);
const str = { type: String, required: true, trim: true, maxlength: 500 },
  num = { type: Number, required: true },
  date = { type: Date, required: true },
  user = { ...str, index: true },
  ttl = { ...date, expires: 0 };
function schema(name: string, fields: Record<string, any>, unique: string[] = []) {
  const s = new Schema(
    {
      _id: { type: String, default: () => randomUUID() },
      org: { ...str, index: true },
      ...fields,
    },
    { timestamps: true, collection: name, strict: "throw" },
  );
  if (unique.length) s.index(Object.fromEntries(unique.map((k) => [k, 1])), { unique: true });
  return { name, schema: s };
}
export const models = [
  schema(
    "employees",
    {
      name: str,
      email: str,
      password: str,
      role: str,
      roles: { type: [String], default: undefined },
      archivedAt: Date,
      department: str,
      position: str,
      division: String,
      regional: String,
      branch: String,
      team: String,
      manager: String,
      group: String,
      active: { type: Boolean, default: true },
      version: { type: Number, default: 0 },
      mute: Boolean,
    },
    ["email"],
  ),
  schema("organizations", {
    name: str,
    brandLogo: String,
    site: str,
    terminal: str,
    active: { type: Boolean, default: true },
    deletedAt: Date,
    start: str,
    end: str,
    days: [Number],
    holidays: [String],
    correction: [String],
    regions: [{ _id: false, name: str, branches: [String] }],
    divisions: [{ _id: false, name: str, departments: [String] }],
  }),
  schema("roles", { name: str, rights: [String], grants: { type: [String], default: undefined } }, [
    "org",
    "name",
  ]),
  schema("permissions", { name: str, key: str, description: String, actions: [String] }, [
    "org",
    "key",
  ]),
  schema(
    "leave_policies",
    {
      name: str,
      days: { ...num, min: 0 },
      steps: [String],
      monthly: Boolean,
      carry: Number,
      expiry: Number,
      department: String,
      group: String,
      division: String,
    },
    ["org", "name", "department", "group", "division"],
  ),
  schema("leave_balance_transactions", {
    user,
    policy: str,
    year: num,
    delta: num,
    reason: str,
    request: String,
  }),
  schema(
    "requests",
    {
      user,
      employee: str,
      department: str,
      kind: str,
      attached: Boolean,
      policy: String,
      start: str,
      end: str,
      dates: [String],
      units: num,
      note: str,
      steps: [String],
      step: num,
      assignee: String,
      status: { ...str, index: true },
      key: str,
      clockIn: String,
      clockOut: String,
      period: String,
    },
    ["user", "key"],
  ),
  schema(
    "leave_attachments",
    {
      user,
      request: str,
      mediaType: str,
      content: { type: Buffer, required: true },
    },
    ["org", "request"],
  ),
  schema("refresh_tokens", { user, expires: ttl, digest: str }, ["digest"]),
  schema("notifications", {
    user,
    message: str,
    read: { type: Boolean, default: false },
  }),
  schema("audit_logs", { user, action: str, request: String, note: String }),
  schema("attendance_qr_challenges", {
    site: str,
    terminal: str,
    region: str,
    branch: str,
    expires: ttl,
  }),
  schema(
    "attendance_events",
    {
      user,
      day: str,
      challenge: str,
      site: str,
      terminal: str,
      region: String,
      branch: String,
      action: str,
      at: str,
      key: str,
      reason: { type: String, maxlength: 300 },
    },
    ["user", "challenge", "action"],
  ),
];
models.at(-1)!.schema.index({ user: 1, day: 1, action: 1 }, { unique: true });
models.at(-1)!.schema.index({ user: 1, key: 1 }, { unique: true });
for (const m of models) {
  if (m.name === "requests") {
    m.schema.index({ org: 1, status: 1, assignee: 1 });
    m.schema.index({ user: 1, start: 1, end: 1, status: 1 });
  }
  if (m.name === "leave_balance_transactions") m.schema.index({ user: 1, policy: 1, year: 1 });
  if (m.name === "notifications") m.schema.index({ user: 1, createdAt: -1 });
  if (m.name === "audit_logs") m.schema.index({ org: 1, createdAt: -1 });
}
export const roles: Record<string, string[]> = {
  Employee: [],
  "Unit Manager": ["review"],
  "Department Head": ["review", "department"],
  "Division Head": ["review", "reports"],
  CEO: ["review", "reports"],
  "HR Officer": ["review", "reports"],
  "HR Department Head": ["review", "reports"],
  "HR Manager": ["review", "reports", "policy"],
  "Attendance Officer": ["reports"],
  "System Administrator": ["admin", "policy", "reports", "terminal", "audit", "review"],
  Auditor: ["audit", "reports"],
  Executive: ["review", "reports"],
};
export const reportsTo: Record<string, string> = {
  Employee: "Unit Manager",
  "Unit Manager": "Department Head",
  "Department Head": "Division Head",
  "Division Head": "CEO",
};
export function check(ok: any, message = "Invalid input"): asserts ok {
  if (!ok) throw new BadRequestException(message);
}
export function permit(ok: any): asserts ok {
  if (!ok) throw new ForbiddenException();
}
export async function hash(s: string, salt = randomBytes(20).toString("hex")) {
  return salt + ":" + ((await promisify(scrypt)(s, salt, 64)) as Buffer).toString("hex");
}
export const safe = "-password -version -__v";
export function local(d = new Date()) {
  return new Date(+d + 7 * 3600000).toISOString();
}
export function day() {
  return local().slice(0, 10);
}
export function validDay(s: string) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().startsWith(s)
  );
}
export const time = /^([01]\d|2[0-3]):[0-5]\d$/;
export function memberships(person: { role: string; roles?: string[] }) {
  return person.roles?.length ? person.roles : [person.role];
}
export function isSystemAdministrator(a: Actor) {
  return a.rights.includes("admin") && memberships(a).includes("System Administrator");
}
export type Actor = {
  _id: string;
  org: string;
  name: string;
  email?: string;
  department: string;
  role: string;
  roles?: string[];
  manager?: string;
  division?: string;
  regional?: string;
  branch?: string;
  group?: string;
  rights: string[];
};
@Injectable()
export class Db implements OnModuleInit {
  constructor(@InjectConnection() readonly conn: Connection) {}
  async onModuleInit() {
    await this.m("attendance_events").syncIndexes();
  }
  m(name: string): Model<any> {
    return this.conn.model(name) as Model<any>;
  }
  async add(name: string, obj: any) {
    return (await this.m(name).create(obj)).toObject();
  }
  tx<T>(fn: () => Promise<T>) {
    return this.conn.transaction(fn);
  }
  // Directory edits and employee assignments serialize on the same organization document.
  async lockDirectory(org: string): Promise<{ name: string; branches: string[] }[]> {
    const record = await this.m("organizations")
      .findOneAndUpdate(
        { _id: org },
        { $inc: { __v: 1 } },
        { returnDocument: "after", projection: { regions: 1 } },
      )
      .lean<{ regions: { name: string; branches: string[] }[] }>();
    check(record, "Organization not found");
    return record.regions || [];
  }
  async log(a: Actor, action: string, request?: string, note?: string) {
    await this.add("audit_logs", {
      org: a.org,
      user: a._id,
      action,
      request,
      note,
    });
  }
  async notify(org: string, user: string, message: string) {
    if (await this.m("employees").exists({ _id: user, org, mute: { $ne: true } }))
      await this.add("notifications", { org, user, message });
  }
  async policies(a: Actor) {
    const list = await this.m("leave_policies").find({ org: a.org }).lean<any[]>();
    return list
      .filter(
        (p) =>
          (!p.division || p.division === a.division) &&
          (!p.department || p.department === a.department) &&
          (!p.group || p.group === a.group),
      )
      .sort(
        (a, b) =>
          Number(!!b.department) * 4 +
          Number(!!b.group) * 2 +
          Number(!!b.division) -
          Number(!!a.department) * 4 -
          Number(!!a.group) * 2 -
          Number(!!a.division),
      )
      .filter((p, i, arr) => arr.findIndex((x) => x.name === p.name) === i);
  }
  // Called under the employee write lock. Never mutate earlier ledger entries.
  async reconcile(a: Actor, p: any) {
    const user = a._id,
      policy = p._id,
      month = +day().slice(5, 7),
      year = +day().slice(0, 4),
      org = a.org;
    const rows = await this.m("leave_balance_transactions").find({
      user,
      policy,
      year,
    });
    const sum = (reason: string) =>
      rows.reduce((n, r) => n + (r.reason === reason ? r.delta : 0), 0);
    const base = grant(p.days, p.monthly, month);
    const prior = p.carry ? await this.balance(user, policy, year - 1) : 0;
    const taken = await this.m("requests").find({
      user,
      policy,
      status: { $in: ["Pending", "Approved"] },
      start: {
        $gte: `${year}-01-01`,
        $lte: `${year}-${String(p.expiry || 12).padStart(2, "0")}-31`,
      },
    });
    const carry = rollover(
      prior,
      p.carry || 0,
      p.expiry || 12,
      month,
      taken.reduce((n, r) => n + r.units, 0),
    );
    for (const [reason, target] of Object.entries({
      Grant: base,
      Carry: carry,
    })) {
      const delta = target - sum(reason);
      if (Math.abs(delta) > 1e-8)
        await this.add("leave_balance_transactions", {
          org,
          user,
          policy,
          year,
          reason,
          delta,
        });
    }
    return { days: base + carry, left: await this.balance(user, policy, year) };
  }
  async balance(user: string, policy: string, year: number) {
    return (
      (
        await this.m("leave_balance_transactions").aggregate([
          { $match: { user, policy, year } },
          { $group: { _id: null, n: { $sum: "$delta" } } },
        ])
      )[0]?.n || 0
    );
  }
}
@Global()
@Module({
  imports: [MongooseModule.forFeature(models)],
  providers: [Db],
  exports: [Db],
})
export class Database {}
