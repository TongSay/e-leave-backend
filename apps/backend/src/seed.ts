import "reflect-metadata";
import mongoose from "mongoose";
import { models, roles, reportsTo, hash, Db, day } from "./database";
import { Workflow } from "./requests";
import { randomUUID } from "crypto";
const samplePeople = [
  {
    name: "Sok Chan",
    role: "Unit Manager",
    position: "Team Lead",
    department: "Design",
    division: "Digital Banking",
    email: "sok@example.test",
  },
  {
    name: "Dara Sok",
    role: "Employee",
    position: "Product Designer",
    department: "Design",
    division: "Digital Banking",
    email: "dara@example.test",
  },
  {
    name: "Vannak Neang",
    role: "Department Head",
    position: "Department Head",
    department: "Design",
    division: "Digital Banking",
    email: "vannak@example.test",
  },
  {
    name: "Chea Vireak",
    role: "Division Head",
    position: "Digital Banking Division Head",
    department: "Digital Products",
    division: "Digital Banking",
    email: "chea@example.test",
  },
  {
    name: "Malis Sok",
    role: "CEO",
    position: "Chief Executive Officer",
    department: "Service",
    division: "Operations",
    email: "ceo@example.test",
  },
  {
    name: "Nary Vuth",
    role: "HR Officer",
    position: "HR Officer",
    department: "HR",
    division: "Human Resources",
    email: "nary@example.test",
  },
  {
    name: "Lina Kim",
    role: "HR Manager",
    position: "HR Manager",
    department: "HR",
    division: "Human Resources",
    email: "lina@example.test",
  },
  {
    name: "Srey Mom",
    role: "Department Head",
    roles: ["Department Head", "HR Department Head"],
    position: "Department Head · HR Department Head",
    department: "HR",
    division: "Human Resources",
    email: "srey@example.test",
  },
  {
    name: "Sophea Chhim",
    role: "Attendance Officer",
    position: "Attendance Officer",
    department: "Branch Operations",
    division: "Operations",
    email: "sophea@example.test",
  },
  {
    name: "Admin User",
    role: "System Administrator",
    position: "Administrator",
    department: "IT Support",
    division: "Information Technology",
    email: "admin@example.test",
  },
  {
    name: "Rithy Chan",
    role: "Auditor",
    position: "Internal Auditor",
    department: "Accounting",
    division: "Finance",
    email: "rithy@example.test",
  },
  {
    name: "Borey Lim",
    role: "Executive",
    position: "Executive Director",
    department: "Service",
    division: "Operations",
    email: "borey@example.test",
  },
];
async function seedSamplePeople(db: Db, org: string, pass: string) {
  const staff: Record<string, any> = {};
  for (const person of samplePeople) {
    const previous = await db.m("employees").findOne({ org, email: person.email });
    const fields = {
      ...person,
      org,
      active: true,
      regional: "Phnom Penh",
      branch: "Sen Sok",
      password: previous?.password || (await hash(pass)),
    };
    const user = previous
      ? await db
          .m("employees")
          .findOneAndUpdate({ _id: previous._id }, { $set: fields }, { new: true })
      : await db.add("employees", fields);
    if (!staff[person.role]) staff[person.role] = user;
    if ("roles" in person && person.roles)
      for (const role of person.roles) if (!staff[role]) staff[role] = user;
  }
  for (const [reportRole, managerRole] of Object.entries(reportsTo)) {
    const report = staff[reportRole],
      manager = staff[managerRole];
    await db.m("employees").updateOne({ _id: report._id }, { $set: { manager: manager._id } });
    report.manager = manager._id;
  }
  if (staff["HR Department Head"]) {
    const manager = staff["Division Head"];
    await db
      .m("employees")
      .updateOne({ _id: staff["HR Department Head"]._id }, { $set: { manager: manager._id } });
    staff["HR Department Head"].manager = manager._id;
  }
  return staff;
}
async function migrateSampleRoles(db: Db, org: string, pass: string) {
  const roleStore = db.m("roles");
  const old = await roleStore.findOne({ org, name: "Supervisor" });
  const current = await roleStore.findOne({ org, name: "Unit Manager" });
  if (old) {
    if (current) await roleStore.deleteOne({ _id: old._id });
    else await roleStore.updateOne({ _id: old._id }, { $set: { name: "Unit Manager" } });
  }
  for (const [name, rights] of Object.entries(roles))
    await roleStore.updateOne(
      { org, name },
      { $set: { rights }, $setOnInsert: { org, name } },
      { upsert: true },
    );
  const specialHrHeads = await db.m("employees").find({
    org,
    $or: [
      { role: "HR Department Head" },
      { roles: "HR Department Head" },
      { hrLeaveApprover: true },
    ],
  });
  for (const employee of specialHrHeads) {
    const employeeRoles = employee.roles?.length ? employee.roles : [employee.role];
    const roles = new Set(employeeRoles);
    roles.add("Department Head");
    roles.add("HR Department Head");
    await db.m("employees").collection.updateOne(
      { _id: employee._id },
      {
        $set: {
          role: employee.role === "HR Department Head" ? "Department Head" : employee.role,
          roles: [...roles],
        },
      },
    );
  }
  await db.m("employees").collection.updateMany({ org }, { $unset: { hrLeaveApprover: "" } });
  const employees = await db
    .m("employees")
    .find({ org, $or: [{ role: "Supervisor" }, { roles: "Supervisor" }] });
  for (const employee of employees) {
    const fields: any = {};
    if (employee.role === "Supervisor") fields.role = "Unit Manager";
    if (employee.roles?.includes("Supervisor"))
      fields.roles = [
        ...new Set(
          employee.roles.map((role: string) => (role === "Supervisor" ? "Unit Manager" : role)),
        ),
      ];
    await db.m("employees").updateOne({ _id: employee._id }, { $set: fields });
  }
  const organization = await db.m("organizations").findById(org);
  if (organization.correction?.includes("Supervisor"))
    await db.m("organizations").updateOne(
      { _id: organization._id },
      {
        $set: {
          correction: organization.correction.map((role: string) =>
            role === "Supervisor" ? "Unit Manager" : role,
          ),
        },
      },
    );
  for (const collection of ["leave_policies", "requests"]) {
    const rows = await db.m(collection).find({ org, steps: "Supervisor" });
    for (const row of rows)
      await db.m(collection).updateOne(
        { _id: row._id },
        {
          $set: {
            steps: row.steps.map((role: string) => (role === "Supervisor" ? "Unit Manager" : role)),
          },
        },
      );
  }
  return seedSamplePeople(db, org, pass);
}
async function run() {
  const pass = process.env.SEED_PASSWORD;
  if (!pass || pass.length < 12 || process.env.NODE_ENV === "production")
    throw Error("Development only. Set SEED_PASSWORD (12+ characters)");
  const c = await mongoose.createConnection(process.env.MONGO_URI!).asPromise();
  for (const m of models) await c.model(m.name, m.schema).init();
  const db = new Db(c),
    org = "sample";
  // Demonstration geography only. Each organization owns its own region catalogue.
  const regions = [
    {
      name: "Phnom Penh",
      branches: ["Chamkar Mon", "Daun Penh", "Sen Sok", "Tuol Kouk", "Chbar Ampov"],
    },
    { name: "Kandal", branches: ["Kien Svay", "Saang", "Ta Khmau"] },
    { name: "Siem Reap", branches: ["Angkor Chum", "Puok", "Siem Reap Central", "Sotr Nikum"] },
    { name: "Battambang", branches: ["Battambang Central", "Bavel", "Moung Ruessei"] },
    { name: "Kampong Cham", branches: ["Batheay", "Kampong Cham Central", "Prey Chhor"] },
    { name: "Kampot", branches: ["Chhouk", "Kampot Central", "Kampong Trach"] },
    { name: "Takeo", branches: ["Doun Kaev", "Tram Kak"] },
    { name: "Banteay Meanchey", branches: ["Mongkol Borei", "Poipet", "Serei Saophoan"] },
  ];
  const divisions = [
    {
      name: "Information Technology",
      departments: [
        "Application Development",
        "Cybersecurity",
        "IT Infrastructure",
        "IT Support",
        "Data Management",
      ],
    },
    { name: "Finance", departments: ["Accounting", "Budgeting", "Financial Planning", "Treasury"] },
    {
      name: "Operations",
      departments: ["Branch Operations", "Payment Operations", "Service", "Customer Support"],
    },
    { name: "Human Resources", departments: ["HR", "Learning and Development", "Recruitment"] },
    { name: "Digital Banking", departments: ["Design", "Digital Products", "Mobile Banking"] },
  ];
  if (await db.m("organizations").exists({ _id: org })) {
    await db
      .m("organizations")
      .updateOne({ _id: org, regions: { $exists: false } }, { $set: { regions } });
    await db.tx(async () => {
      const sample = await db.m("organizations").findById(org);
      if (
        sample.regions.some((r: any) => r.name === "Phnom Penh" && r.branches.includes("Sen Sok"))
      )
        await db.m("employees").updateMany(
          {
            org,
            regional: null,
            branch: null,
            email: {
              $in: [
                "dara@example.test",
                "sok@example.test",
                "lina@example.test",
                "admin@example.test",
              ],
            },
          },
          { $set: { regional: "Phnom Penh", branch: "Sen Sok" } },
        );
      const setup = await db
        .m("organizations")
        .updateOne({ _id: org, divisions: { $exists: false } }, { $set: { divisions } });
      if (setup.modifiedCount)
        for (const d of divisions)
          await db
            .m("employees")
            .updateMany(
              { org, division: { $in: [null, ""] }, department: { $in: d.departments } },
              { $set: { division: d.name } },
            );
    });
    await migrateSampleRoles(db, org, pass);
    return;
  }
  await db.add("organizations", {
    _id: org,
    org,
    name: "E-Leave Studio",
    regions,
    divisions,
    site: "Phnom Penh HQ",
    terminal: "Reception",
    start: "08:00",
    end: "17:00",
    days: [1, 2, 3, 4, 5],
    holidays: [],
    correction: ["Unit Manager"],
  });
  for (const [name, rights] of Object.entries(roles)) await db.add("roles", { name, org, rights });
  const staff = await seedSamplePeople(db, org, pass);
  const policies = [];
  for (const [i, name] of [
    "Annual Leave",
    "Sick Leave",
    "Personal Leave",
    "Maternity Leave",
    "Paternity Leave",
    "Special Leave",
    "Compassionate Leave",
    "Unpaid Leave",
  ].entries())
    policies.push(
      await db.add("leave_policies", {
        org,
        name,
        days: [18, 10, 5][i] || 0,
        department: "",
        group: "",
        division: "",
        steps: ["Unit Manager", "HR Manager"],
      }),
    );
  const w = new Workflow(db);
  const dates: string[] = [];
  for (let i = 1; dates.length < 10; i++) {
    const d = new Date(Date.parse(day()) - i * 86400000);
    if (d.getUTCFullYear() !== +day().slice(0, 4)) break;
    if (d.getUTCDay() % 6) dates.push(d.toISOString().slice(0, 10));
  }
  if (dates.length === 10) {
    for (const [i, n, count] of [
      [0, 9, 4],
      [1, 5, 1],
      [2, 4, 2],
      [0, 2, 2],
    ]) {
      const r = await w.submit(staff.Employee, {
        start: dates[n],
        end: dates[n - count + 1],
        policy: policies[1]._id,
        note: ["Family trip", "Medical appointment", "Personal commitments"][i],
        key: randomUUID(),
        period: "Full day",
      });
      if (n !== 2)
        for (const approver of [
          staff["Unit Manager"],
          staff["Department Head"],
          staff["HR Department Head"],
        ])
          await w.act({ ...approver, rights: roles[approver.role] }, r._id, {
            action: "Approve",
          });
    }
  }
}
run().finally(() => mongoose.disconnect());
