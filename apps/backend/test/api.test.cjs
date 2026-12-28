const { spawn, execFileSync } = require("node:child_process");
function db(operation) {
  return JSON.parse(
    execFileSync(
      process.execPath,
      [
        "-e",
        `const m=require('mongoose');m.connect(process.env.MONGO_URI).then(async()=>{const db=m.connection.db;console.log(JSON.stringify(await db.${operation}))}).finally(()=>m.disconnect())`,
      ],
      { env, encoding: "utf8" },
    ),
  );
}
const { randomUUID, randomBytes } = require("node:crypto");
const id = randomBytes(6).toString("hex"),
  env = {
    ...process.env,
    JWT_SECRET: randomBytes(40).toString("hex"),
    SEED_PASSWORD: randomUUID(),
    PORT: "3143",
    DEMO: "false",
    PLATFORM_ADMIN_EMAILS: "admin@example.test",
    MONGO_URI: `mongodb://127.0.0.1:${process.env.TEST_MONGO_PORT || 27017}/test_${id}?replicaSet=rs0&directConnection=true`,
  };
const base = "http://127.0.0.1:3143/api/v1/";
const call = async (path, token, body, method) => {
  const r = await fetch(base + path, {
    method: method || (body ? "POST" : "GET"),
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${token}`,
    },
  });
  return { status: r.status, data: await r.json() };
};
async function updateStaff(staff) {
  const row = (await call("employees", admin)).data.find((r) => r.email === staff.email);
  return (await call("employees/" + row._id, admin, staff, "PATCH")).status;
}
const login = async (name) =>
  (
    await call("auth/login", null, {
      email: name + "@example.test",
      password: env.SEED_PASSWORD,
    })
  ).data;
let app,
  connection,
  emp,
  supervisor,
  hr,
  admin,
  departmentHead,
  hrHead,
  ceo,
  policy,
  employeeManager,
  departmentHeadManager;
jest.setTimeout(60000);
beforeAll(async () => {
  execFileSync(process.execPath, ["dist/seed.js"], { env });
  app = spawn(process.execPath, ["dist/main.js"], {
    env,
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 60; i++) {
    try {
      if ((await call("ready")).status === 200) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  [emp, supervisor, hr, admin, departmentHead, hrHead, ceo] = await Promise.all(
    ["dara", "sok", "lina", "admin", "vannak", "srey", "ceo"].map(
      async (n) => (await login(n)).access,
    ),
  );
  policy = (await call("requests/balances", emp)).data[0];
  const people = (await call("employees", admin)).data;
  employeeManager = people.find((p) => p.email === "sok@example.test")._id;
  departmentHeadManager = people.find((p) => p.email === "vannak@example.test")._id;
});
afterAll(async () => {
  app?.kill();
  db("dropDatabase()");
});
test("login required, demo disabled, role scopes", async () => {
  expect((await call("dashboard")).status).toBe(401);
  expect((await call("auth/demo", null, { role: "Employee" })).status).toBe(403);
  for (const path of ["reports", "employees", "audit", "requests/inbox"])
    expect((await call(path, emp)).status).toBe(403);
});
test("platform admin manages organization lifecycle, branding and a first admin", async () => {
  expect((await call("platform/organizations", emp)).status).toBe(403);
  expect((await call("dashboard", admin)).data.platformAdmin).toBe(true);
  expect((await call("dashboard", emp)).data.platformAdmin).toBe(false);
  const logo =
    "data:image/png;base64," +
    (
      await require("sharp")({
        create: { width: 12, height: 12, channels: 3, background: "blue" },
      })
        .png()
        .toBuffer()
    ).toString("base64");
  const password = randomUUID();
  const created = await call("platform/organizations", admin, {
    name: "Cedar Finance",
    site: "Cedar HQ",
    region: "Central",
    branch: "Riverside",
    division: "Operations",
    department: "Administration",
    adminName: "Cedar Admin",
    adminEmail: "cedar-admin@example.test",
    adminPassword: password,
    brandLogo: logo,
  });
  expect(created.status).toBe(201);
  const orgId = created.data._id;
  const listed = (await call("platform/organizations", admin)).data.find((o) => o._id === orgId);
  expect(listed).toMatchObject({ name: "Cedar Finance", active: true, members: 1 });
  expect(listed.brandLogo).toMatch(/^data:image\/jpeg;base64,/);
  const login = await call("auth/login", null, {
    email: "cedar-admin@example.test",
    password,
  });
  expect(login.status).toBe(201);
  let home = await call("dashboard", login.data.access);
  expect(home.data.platformAdmin).toBe(false);
  expect(home.data.org.regions[0].branches).toEqual(["Riverside"]);
  expect(home.data.roles).toContain("HR Department Head");
  expect(
    (await call(`platform/organizations/${orgId}`, emp, { name: "Not allowed" }, "PATCH")).status,
  ).toBe(403);
  expect(
    (await call(`platform/organizations/${orgId}`, admin, { name: "Cedar Group" }, "PATCH")).status,
  ).toBe(200);
  expect(
    (await call(`platform/organizations/${orgId}`, admin, { active: false }, "PATCH")).status,
  ).toBe(200);
  expect((await call("dashboard", login.data.access)).status).toBe(200);
  expect((await call("attendance", login.data.access)).status).toBe(200);
  expect(
    (await call("attendance/qr", login.data.access, { region: "Central", branch: "Riverside" }))
      .status,
  ).toBe(409);
  expect(
    (
      await call("requests", login.data.access, {
        key: randomUUID(),
        policy: "missing",
        start: "2026-12-20",
        end: "2026-12-20",
        note: "Paused organization test",
        period: "Full day",
      })
    ).status,
  ).toBe(409);
  expect(
    (await call(`platform/organizations/${orgId}`, admin, { active: true }, "PATCH")).status,
  ).toBe(200);
  expect(
    (await call("attendance/qr", login.data.access, { region: "Central", branch: "Riverside" }))
      .status,
  ).toBe(201);
  expect((await call(`platform/organizations/${orgId}`, admin, undefined, "DELETE")).status).toBe(
    200,
  );
  expect((await call("dashboard", login.data.access)).status).toBe(401);
  expect(
    (await call("auth/login", null, { email: "cedar-admin@example.test", password })).status,
  ).toBe(401);
  expect((await call(`platform/organizations/${orgId}/restore`, admin, {})).status).toBe(201);
  const restored = await call("auth/login", null, { email: "cedar-admin@example.test", password });
  expect(restored.status).toBe(201);
  expect((await call("dashboard", login.data.access)).status).toBe(401);
  home = await call("dashboard", restored.data.access);
  expect(home.data.org.active).toBe(false);
  expect(home.data.org.deletedAt).toBeUndefined();
});
test("every application role is seeded and Srey has both department-head roles", async () => {
  const rows = (await call("roles", admin)).data;
  const roleNames = rows.map((r) => r.name);
  expect(roleNames).toEqual([
    "Employee",
    "Unit Manager",
    "Department Head",
    "Division Head",
    "CEO",
    "HR Officer",
    "HR Department Head",
    "HR Manager",
    "Attendance Officer",
    "System Administrator",
    "Auditor",
    "Executive",
  ]);
  expect(roleNames).not.toContain("Supervisor");
  expect(roleNames).toContain("HR Department Head");
  const samples = [
    "dara",
    "sok",
    "vannak",
    "chea",
    "ceo",
    "nary",
    "lina",
    "srey",
    "sophea",
    "admin",
    "rithy",
    "borey",
  ];
  const people = (await call("employees", admin)).data;
  const byEmail = Object.fromEntries(people.map((p) => [p.email, p]));
  const expectedSamples = [
    "Employee",
    "Unit Manager",
    "Department Head",
    "Division Head",
    "CEO",
    "HR Officer",
    "HR Manager",
    "Department Head",
    "Attendance Officer",
    "System Administrator",
    "Auditor",
    "Executive",
  ];
  expect(samples.map((name) => byEmail[`${name}@example.test`]?.role)).toEqual(expectedSamples);
  expect(byEmail["srey@example.test"].roles).toEqual(["Department Head", "HR Department Head"]);
  expect(byEmail["srey@example.test"]).not.toHaveProperty("hrLeaveApprover");
  expect(byEmail["srey@example.test"].manager).toBe(byEmail["chea@example.test"]._id);
  expect(byEmail["dara@example.test"].manager).toBe(byEmail["sok@example.test"]._id);
  expect(byEmail["sok@example.test"].manager).toBe(byEmail["vannak@example.test"]._id);
  expect(byEmail["vannak@example.test"].manager).toBe(byEmail["chea@example.test"]._id);
  expect(byEmail["chea@example.test"].manager).toBe(byEmail["ceo@example.test"]._id);
  const employee = byEmail["dara@example.test"];
  const wrongManager = await call(
    `employees/${employee._id}`,
    admin,
    {
      name: employee.name,
      email: employee.email,
      role: "Employee",
      department: employee.department,
      position: employee.position,
      active: employee.active,
      division: employee.division,
      regional: employee.regional,
      branch: employee.branch,
      manager: departmentHeadManager,
    },
    "PATCH",
  );
  expect(wrongManager.status).toBe(400);
});
test("leave approval follows the requester role and assigned reporting line", async () => {
  const people = (await call("employees", admin)).data;
  const idByEmail = Object.fromEntries(people.map((p) => [p.email, p._id]));
  const hrHeadId = idByEmail["srey@example.test"];
  const ceoId = idByEmail["ceo@example.test"];

  const submitLeave = async (token, label) => {
    const today = new Date(Date.now() + 25200000).toISOString().slice(0, 10);
    const history = (await call("requests", token)).data;
    let date;
    for (let i = 1; i < 366; i++) {
      const d = new Date(`${today}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + i);
      const candidate = d.toISOString().slice(0, 10);
      if (
        candidate.slice(0, 4) === today.slice(0, 4) &&
        d.getUTCDay() % 6 &&
        !history.some(
          (request) =>
            request.status === "Pending" && request.start <= candidate && request.end >= candidate,
        )
      ) {
        date = candidate;
        break;
      }
    }
    expect(date).toBeDefined();
    return call("requests", token, {
      key: randomUUID(),
      policy: policy._id,
      period: "Full day",
      start: date,
      end: date,
      note: `Routing test ${label}`,
    });
  };
  const approve = (request, token) =>
    call(`requests/${request._id}/action`, token, { action: "Approve" });

  const employeeRequest = await submitLeave(emp, "employee");
  expect(employeeRequest.status).toBe(201);
  expect(employeeRequest.data.steps).toEqual([
    "Unit Manager",
    "Department Head",
    "HR Department Head",
  ]);
  expect(employeeRequest.data.assignee).toBe(idByEmail["sok@example.test"]);
  db(
    "collection('employees').updateOne({email:'dara@example.test'},{$set:{department:'HR',division:'Human Resources'}})",
  );
  let result = await approve(employeeRequest.data, supervisor);
  expect(result.data.assignee).toBe(idByEmail["vannak@example.test"]);
  db(
    "collection('employees').updateOne({email:'dara@example.test'},{$set:{department:'Design',division:'Digital Banking'}})",
  );
  result = await approve(employeeRequest.data, departmentHead);
  expect(result.data.assignee).toBe(hrHeadId);
  expect((await approve(employeeRequest.data, departmentHead)).status).toBe(403);
  result = await approve(employeeRequest.data, hrHead);
  expect(result.data.status).toBe("Approved");

  const managerRequest = await submitLeave(supervisor, "unit manager");
  expect(managerRequest.status).toBe(201);
  expect(managerRequest.data.steps).toEqual(["Department Head", "HR Department Head"]);
  expect(managerRequest.data.assignee).toBe(idByEmail["vannak@example.test"]);
  result = await approve(managerRequest.data, departmentHead);
  expect(result.data.assignee).toBe(hrHeadId);
  result = await approve(managerRequest.data, hrHead);
  expect(result.data.status).toBe("Approved");

  const headRequest = await submitLeave(departmentHead, "department head");
  expect(headRequest.status).toBe(201);
  expect(headRequest.data.steps).toEqual(["HR Department Head", "CEO"]);
  expect(headRequest.data.assignee).toBe(hrHeadId);
  result = await approve(headRequest.data, hrHead);
  expect(result.data.assignee).toBe(ceoId);
  result = await approve(headRequest.data, ceo);
  expect(result.data.status).toBe("Approved");

  const hrApproverRequest = await submitLeave(hrHead, "HR approver");
  expect(hrApproverRequest.status).toBe(201);
  expect(hrApproverRequest.data.steps).toEqual(["CEO"]);
  expect(hrApproverRequest.data.assignee).toBe(ceoId);
  expect((await approve(hrApproverRequest.data, hrHead)).status).toBe(403);
  result = await approve(hrApproverRequest.data, ceo);
  expect(result.data.status).toBe("Approved");
});
test("refresh rotates and revokes old access and refresh tokens", async () => {
  const session = await login("dara");
  const rotate = () => call("auth/refresh", null, { refresh: session.refresh });
  const result = await rotate();
  expect(result.status).toBe(201);
  expect((await rotate()).status).toBe(401);
  expect((await call("dashboard", session.access)).status).toBe(401);
  expect((await call("dashboard", result.data.access)).status).toBe(200);
});
test("balance, idempotency, overlap, attachment permissions, multi-step reviewers, self-approval blocked", async () => {
  const today = new Date(Date.now() + 25200000);
  const year = today.getUTCFullYear();
  const history = (await call("requests", emp)).data;
  let date;
  for (let i = 1; i < 365; i++) {
    const d = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + i),
    );
    date = d.toISOString().slice(0, 10);
    if (
      d.getUTCFullYear() === year &&
      d.getUTCDay() % 6 &&
      !history.some((x) => x.start <= date && x.end >= date)
    )
      break;
  }
  const image =
    "data:image/png;base64," +
    (
      await require("sharp")({
        create: { width: 12, height: 12, channels: 3, background: "red" },
      })
        .png()
        .toBuffer()
    ).toString("base64");
  const body = {
    key: randomUUID(),
    policy: policy._id,
    period: "Half day",
    start: date,
    end: date,
    note: "Test appointment",
    image,
  };
  const initialBalance = (await call("requests/balances", emp)).data[0].left;
  const r = await call("requests", emp, body);
  expect(r.status).toBe(201);
  expect(r.data.units).toBe(0.5);
  expect((await call("requests", emp, body)).data._id).toBe(r.data._id);
  expect((await call("requests", emp, { ...body, key: randomUUID() })).status).toBe(400);
  const path = "requests/" + r.data._id;
  expect((await call(path + "/attachment", supervisor)).data.image).toMatch(/^data:image\/jpeg/);
  expect((await call(path + "/attachment", hr)).status).toBe(403);
  const approve = (u) => call(path + "/action", u, { action: "Approve" });
  expect((await approve(emp)).status).toBe(403);
  expect((await approve(hr)).status).toBe(403);
  expect((await approve(supervisor)).data.status).toBe("Pending");
  expect((await approve(departmentHead)).data.status).toBe("Pending");
  expect((await approve(hrHead)).data.status).toBe("Approved");
  expect((await call("requests/balances", emp)).data[0].left).toBe(initialBalance - 0.5);
});
test("branch terminal QR is System-Administrator-only, stays active until replaced, and is branch-scoped", async () => {
  const qrBody = { region: "Phnom Penh", branch: "Sen Sok" };
  for (const token of [emp, supervisor, hr])
    expect((await call("attendance/qr", token, qrBody)).status).toBe(403);
  expect((await call("attendance/qr", admin, qrBody)).status).toBe(201);
  const qr = async (body = qrBody) => (await call("attendance/qr", admin, body)).data._id;
  const scan = (b) => call("attendance/scan", emp, b);
  const wrongBranch = await qr({ region: "Phnom Penh", branch: "Chamkar Mon" });
  expect((await scan({ challenge: wrongBranch, action: "In", key: randomUUID() })).status).toBe(
    400,
  );
  const replacedChallenge = await qr();
  const challenge = await qr();
  expect(
    (await scan({ challenge: replacedChallenge, action: "In", key: randomUUID() })).status,
  ).toBe(400);
  const storedChallenge = db(
    `collection('attendance_qr_challenges').findOne({_id:'${challenge}'})`,
  );
  expect(new Date(storedChallenge.expires).getUTCFullYear()).toBe(9999);
  const body = { challenge, action: "In", key: randomUUID(), reason: "Traffic delay" };
  const one = await scan(body);
  expect(one.status).toBe(201);
  expect((await scan(body)).data._id).toBe(one.data._id);
  expect(
    (await call("dashboard", supervisor)).data.notifications.some((n) =>
      n.message.includes("Dara Sok · Attendance In"),
    ),
  ).toBe(true);
  const managerCheckIn = await call("attendance/scan", supervisor, {
    challenge,
    action: "In",
    key: randomUUID(),
    reason: "Manager attendance test",
  });
  expect(managerCheckIn.status).toBe(201);
  expect(
    (await call("dashboard", departmentHead)).data.notifications.some((n) =>
      n.message.includes("Sok Chan · Attendance In"),
    ),
  ).toBe(true);
  const checkOut = { ...body, key: randomUUID(), action: "Out" };
  expect((await scan(checkOut)).status).toBe(201);
  expect((await scan({ ...checkOut, key: randomUUID() })).status).toBe(400);
  expect(
    (await scan({ ...body, key: randomUUID(), challenge: await qr(), action: "Out" })).status,
  ).toBe(400);
  const expired = await qr();
  db(
    `collection('attendance_qr_challenges').updateOne({_id:'${expired}'},{$set:{expires:new Date(0)}})`,
  );
  expect((await scan({ challenge: expired, action: "Out", key: randomUUID() })).status).toBe(400);
});
test("index constraints and input validation", async () => {
  const indexes = db("collection('attendance_events').indexes()");
  expect(indexes.filter((x) => x.unique)).toHaveLength(3);
  expect((await call("requests", emp, { user: "other" })).status).toBe(400);
});
test("correction leaves append-only events intact and reconciles daily times", async () => {
  const userId = (await call("dashboard", emp)).data.me._id;
  const date = (await call("attendance", emp)).data[0].date;
  const r = await call("requests", emp, {
    period: "Correction",
    policy: "",
    start: date,
    end: date,
    clockIn: "08:05",
    clockOut: "17:05",
    note: "Correct time",
    key: randomUUID(),
  });
  expect(r.status).toBe(201);
  expect(
    (
      await call(`requests/${r.data._id}/action`, supervisor, {
        action: "Approve",
      })
    ).data.status,
  ).toBe("Approved");
  const summary = (await call("attendance", emp)).data[0];
  expect(summary.corrected).toBe(true);
  expect(summary.start).toBe("08:05");
  expect(db(`collection('attendance_events').countDocuments({user:'${userId}'})`)).toBe(2);
});
test("department policy, rejection, withdrawal and reservations", async () => {
  const create = {
    name: "Study Leave",
    days: 2,
    department: "Design",
    steps: ["Unit Manager"],
  };
  expect((await call("policies", emp, create)).status).toBe(403);
  const p = await call("policies", hr, create);
  expect(p.status).toBe(201);
  const balances = async () =>
    (await call("requests/balances", emp)).data.find((row) => row._id === p.data._id).left;
  expect(await balances()).toBe(2);
  const today = new Date(Date.now() + 25200000);
  const year = today.getUTCFullYear();
  const date = (i) => new Date(Date.UTC(year, 0, i)).toISOString().slice(0, 10);
  const history = (await call("requests", emp)).data;
  let i =
    Math.floor(
      (Date.UTC(year, today.getUTCMonth(), today.getUTCDate()) - Date.UTC(year, 0, 1)) / 86400000,
    ) + 1;
  while (
    i < 360 &&
    (new Date(date(i)).getUTCDay() !== 1 ||
      history.some((r) => r.start <= date(i + 4) && r.end >= date(i)))
  )
    i++;
  const req = {
    policy: p.data._id,
    start: date(i),
    end: date(i),
    note: "Study leave",
    period: "Full day",
  };
  const apply = (b) => call("requests", emp, { ...req, ...b, key: randomUUID() });
  expect((await apply({ end: date(i + 3) })).status).toBe(400);
  const first = await apply({});
  expect(await balances()).toBe(1);
  expect(
    (
      await call(`requests/${first.data._id}/action`, supervisor, {
        action: "Reject",
        note: "Schedule conflict",
      })
    ).data.status,
  ).toBe("Rejected");
  expect(await balances()).toBe(2);
  const second = await apply({
    period: "Hourly",
    clockIn: "08:00",
    clockOut: "12:30",
  });
  expect(await balances()).toBe(1.5);
  expect(
    (
      await call(`requests/${second.data._id}/action`, emp, {
        action: "Withdraw",
      })
    ).data.status,
  ).toBe("Withdrawn");
  expect(await balances()).toBe(2);
  const selected = await apply({ dates: [date(i), date(i + 2)], end: date(i + 2) });
  expect(selected.status).toBe(201);
  expect(selected.data.units).toBe(2);
  expect(selected.data.dates).toEqual([date(i), date(i + 2)]);
  expect(await balances()).toBe(0);
  expect(
    (
      await call(`requests/${selected.data._id}/action`, supervisor, {
        action: "Reject",
        note: "Test selection",
      })
    ).data.status,
  ).toBe("Rejected");
  expect(await balances()).toBe(2);
  const gap = await apply({ start: date(i + 1), end: date(i + 1) });
  expect(gap.status).toBe(201);
  expect(gap.data.units).toBe(1);
  expect(
    (
      await call(`requests/${gap.data._id}/action`, supervisor, {
        action: "Reject",
        note: "Test gap date",
      })
    ).data.status,
  ).toBe("Rejected");
  expect(await balances()).toBe(2);
});
test("Sick Leave allows backdated requests within the current year only", async () => {
  const { org } = (await call("dashboard", emp)).data;
  const policies = (await call("requests/balances", emp)).data;
  const sick = policies.find((p) => p.name.toLowerCase() === "sick leave");
  const annual = policies.find((p) => p.name.toLowerCase() === "annual leave");
  expect(sick).toBeDefined();
  expect(annual).toBeDefined();
  const today = new Date(Date.now() + 25200000);
  const todayString = today.toISOString().slice(0, 10);
  const history = (await call("requests", emp)).data;
  let pastDate;
  for (let offset = 1; offset <= 365; offset++) {
    const candidateDate = new Date(`${todayString}T00:00:00Z`);
    candidateDate.setUTCDate(candidateDate.getUTCDate() - offset);
    const candidate = candidateDate.toISOString().slice(0, 10);
    if (
      candidate.slice(0, 4) === todayString.slice(0, 4) &&
      org.days.includes(candidateDate.getUTCDay()) &&
      !org.holidays.includes(candidate) &&
      !history.some(
        (r) =>
          ["Pending", "Approved"].includes(r.status) &&
          r.units > 0 &&
          r.start <= candidate &&
          r.end >= candidate,
      )
    ) {
      pastDate = candidate;
      break;
    }
  }
  expect(pastDate).toBeDefined();
  const base = {
    start: pastDate,
    end: pastDate,
    dates: [pastDate],
    period: "Full day",
    note: "Medical absence",
  };
  const sickRequest = await call("requests", emp, {
    ...base,
    policy: sick._id,
    key: randomUUID(),
  });
  expect(sickRequest.status).toBe(201);
  expect(sickRequest.data.kind).toBe("Sick Leave");
  expect(
    (
      await call("requests", emp, {
        ...base,
        policy: annual._id,
        key: randomUUID(),
      })
    ).status,
  ).toBe(400);
});
test("permissions configurable, dictionary and audit admin-only", async () => {
  expect((await call("dictionary", emp)).status).toBe(403);
  expect((await call("dictionary", admin)).data.length).toBeGreaterThan(10);
  const employeeRole = (await call("roles", admin)).data.find((r) => r.name === "Employee");
  const change = (rights) =>
    call("roles/" + employeeRole._id, admin, { name: "Employee", rights }, "PATCH");
  expect((await change(["department"])).status).toBe(200);
  expect((await call("reports", emp)).status).toBe(200);
  expect((await change([])).status).toBe(200);
  expect((await call("reports", emp)).status).toBe(403);
});
test("employee branch must match the selected organization region", async () => {
  const staff = {
    name: "Branch Test",
    email: "branch@example.test",
    department: "Service",
    role: "Employee",
    position: "Officer",
    active: true,
    password: randomUUID(),
    manager: employeeManager,
    regional: "Phnom Penh",
  };
  const save = (branch) => call("employees", admin, { ...staff, branch });
  expect((await save("Puok")).status).toBe(400);
  expect((await save("")).status).toBe(400);
  expect((await save("Sen Sok")).status).toBe(201);
  expect(await updateStaff({ ...staff, branch: "*" })).toBe(200);
  expect((await call("employees", admin)).data.find((x) => x.email === staff.email)).toMatchObject({
    regional: "Phnom Penh",
    branch: "*",
  });
});
test("directory reads and writes require the System Administrator role", async () => {
  for (const token of [emp, supervisor, hr]) {
    for (const path of [
      "directory",
      "directory/divisions",
      "directory/departments?division=Finance",
    ])
      expect((await call(path, token)).status).toBe(403);
    const { org } = (await call("dashboard", token)).data;
    expect(org).not.toHaveProperty("regions");
    expect(org).not.toHaveProperty("divisions");
    expect((await call("directory/regions", token, { name: "Other" })).status).toBe(403);
    expect(
      (await call("directory/branches?name=Puok&region=Siem%20Reap", token, undefined, "DELETE"))
        .status,
    ).toBe(403);
  }
});
test("region and branch CRUD preserves staff assignments, rejects duplicates and unsafe deletes", async () => {
  const regions = "directory/regions",
    branches = "directory/branches";
  const send = async (path, body, method) => (await call(path, admin, body, method)).status;
  const region = (name) => regions + "?name=" + name;
  const branch = (area, name) => branches + "?region=" + area + "&name=" + name;
  const staff = {
    name: "Transfer Test",
    email: "transfer@example.test",
    department: "HR",
    position: "Officer",
    active: true,
    password: randomUUID(),
    role: "Employee",
    manager: employeeManager,
  };
  expect(await send(regions, { name: "North" })).toBe(201);
  expect(await send(regions, { name: " north " })).toBe(409);
  expect(await send(regions, { name: "South" })).toBe(201);
  expect(await send(branches, { name: "*", region: "North" })).toBe(400);
  expect(await send(branches, { name: "A", region: "North" })).toBe(201);
  expect(await send(branches, { name: "a", region: "North" })).toBe(409);
  expect(await send(region("North"), undefined, "DELETE")).toBe(409);
  expect(await send("employees", { ...staff, regional: "North", branch: "A" })).toBe(201);
  expect(await send(region("North"), { name: "West" }, "PATCH")).toBe(200);
  expect(await send(branch("West", "A"), { name: "B", region: "South" }, "PATCH")).toBe(200);
  expect((await call("employees", admin)).data.find((u) => u.email === staff.email)).toMatchObject({
    regional: "South",
    branch: "B",
  });
  expect(await send(branch("South", "B"), undefined, "DELETE")).toBe(409);
  expect(await updateStaff({ ...staff, regional: "South", branch: "*" })).toBe(200);
  expect(await send(branch("South", "B"), undefined, "DELETE")).toBe(200);
  expect(await send(region("South"), undefined, "DELETE")).toBe(409);
  expect(await send(region("West"), undefined, "DELETE")).toBe(200);
  expect((await call("directory", admin)).data.some((r) => r.name === "West")).toBe(false);
  expect((await call("audit", admin)).data.some((a) => a.action === "Edit branch")).toBe(true);
});
test("only System Administrator manages custom roles; reserved and duplicate roles are protected", async () => {
  const create = { name: "Regional HR", rights: ["reports"] };
  for (const token of [emp, hr, supervisor]) {
    expect((await call("roles", token)).status).toBe(403);
    expect((await call("roles", token, create)).status).toBe(403);
  }
  const list = (await call("roles", admin)).data;
  const root = list.find((x) => x.name === "System Administrator");
  expect((await call("roles/" + root._id, admin, create, "PATCH")).status).toBe(403);
  expect((await call("roles/" + root._id, admin, undefined, "DELETE")).status).toBe(403);
  expect(
    (
      await call(
        "roles/" + list.find((x) => x.name === "Unit Manager")._id,
        admin,
        undefined,
        "DELETE",
      )
    ).status,
  ).toBe(409);
  expect((await call("roles", admin, { ...create, rights: ["admin"] })).status).toBe(400);
  const result = await call("roles", admin, create);
  expect(result.status).toBe(201);
  const path = "roles/" + result.data._id;
  expect((await call("roles", admin, { ...create, name: "  regional  hr " })).status).toBe(409);
  expect((await call(path, hr, create, "PATCH")).status).toBe(403);
  expect((await call(path, hr, undefined, "DELETE")).status).toBe(403);
  expect((await call(path, admin, { name: "Branch Officer", rights: [] }, "PATCH")).status).toBe(
    200,
  );
  expect((await call("dashboard", admin)).data.roles).toContain("Branch Officer");
  expect((await call(path, admin, undefined, "DELETE")).status).toBe(200);
  expect((await call("dashboard", admin)).data.roles).not.toContain("Branch Officer");
});
test("custom roles link to employees and workflows, with transactional rename and in-use protection", async () => {
  const name = "Leave Specialist",
    rights = ["review"];
  const role = (await call("roles", admin, { name, rights })).data;
  const path = "roles/" + role._id;
  const staff = {
    name: "Custom Reviewer",
    email: "review@example.test",
    department: "HR",
    position: "Officer",
    active: true,
    password: randomUUID(),
    role: name,
    regional: "Phnom Penh",
    branch: "*",
  };
  expect((await call("employees", admin, staff)).status).toBe(201);
  expect((await call(path, admin, undefined, "DELETE")).status).toBe(409);
  expect(
    (await call("policies", admin, { name: "Custom policy", days: 3, steps: [name] })).status,
  ).toBe(201);
  expect((await call(path, admin, { name, rights: [] }, "PATCH")).status).toBe(409);
  const renamed = "Leave Coordinator";
  expect((await call(path, admin, { name: renamed, rights }, "PATCH")).status).toBe(200);
  expect((await call("employees", admin)).data.find((r) => r.email === staff.email).role).toBe(
    renamed,
  );
  expect(
    (await call("policies", admin)).data.find((r) => r.name === "Custom policy").steps,
  ).toEqual([renamed]);
  expect((await call("dashboard", admin)).data.reviewers).toContain(renamed);
  expect(await updateStaff({ ...staff, role: "Employee", manager: employeeManager })).toBe(200);
  expect((await call(path, admin, undefined, "DELETE")).status).toBe(409);
  expect((await call("audit", admin)).data.some((r) => r.action === "Edit role")).toBe(true);
});
test("permissions require System Administrator; protected actions and duplicate names cannot be forged", async () => {
  const input = { name: "Review bundle", actions: ["reports"] };
  for (const token of [emp, supervisor, hr]) {
    expect((await call("permissions", token)).status).toBe(403);
    expect((await call("permissions", token, input)).status).toBe(403);
    expect((await call("permissions/other", token, input, "PATCH")).status).toBe(403);
    expect((await call("permissions/other", token, undefined, "DELETE")).status).toBe(403);
  }
  expect((await call("permissions", admin, { ...input, actions: ["admin"] })).status).toBe(400);
  expect((await call("permissions", admin, { ...input, actions: [] })).status).toBe(400);
  expect((await call("permissions", admin, { ...input, name: " Reports " })).status).toBe(409);
  expect((await call("permissions/reports", admin, input, "PATCH")).status).toBe(409);
  expect((await call("permissions/reports", admin, undefined, "DELETE")).status).toBe(409);
  expect(
    (await call("roles", admin, { name: "Invalid rights", rights: ["not-a-permission"] })).status,
  ).toBe(400);
});
test("permission CRUD, role links and effective access changes without signing in again", async () => {
  const input = { name: "Team data", description: "For test users", actions: ["reports", "audit"] };
  const result = await call("permissions", admin, input);
  expect(result.status).toBe(201);
  const id = result.data._id,
    path = "permissions/" + id;
  expect((await call("permissions", admin, { ...input, name: " team DATA " })).status).toBe(409);
  const employee = (await call("roles", admin)).data.find((r) => r.name === "Employee");
  const assign = (rights) =>
    call("roles/" + employee._id, admin, { name: "Employee", rights }, "PATCH");
  expect((await assign([id, "audit"])).status).toBe(200);
  expect((await call("reports", emp)).status).toBe(200);
  expect((await call("permissions", admin)).data.find((p) => p._id === id).roles).toEqual([
    "Employee",
  ]);
  expect((await call(path, admin, undefined, "DELETE")).status).toBe(409);
  expect(
    (await call(path, admin, { name: "Office terminal", actions: ["terminal"] }, "PATCH")).status,
  ).toBe(200);
  expect((await call("reports", emp)).status).toBe(403);
  const terminalBody = { region: "Phnom Penh", branch: "Sen Sok" };
  expect((await call("attendance/qr", emp, terminalBody)).status).toBe(403);
  expect((await call("audit", emp)).status).toBe(200);
  expect((await assign([])).status).toBe(200);
  expect((await call("attendance/qr", emp, terminalBody)).status).toBe(403);
  expect((await call(path, admin, undefined, "DELETE")).status).toBe(200);
  expect((await call("permissions", admin)).data.some((p) => p._id === id)).toBe(false);
  expect((await call("audit", admin)).data.some((row) => row.action === "Delete permission")).toBe(
    true,
  );
});
test("editing a permission cannot break a live approval chain", async () => {
  const input = { name: "Review queue", actions: ["review"] };
  const permission = (await call("permissions", admin, input)).data;
  const supervisorRole = (await call("roles", admin)).data.find((r) => r.name === "Unit Manager");
  const assign = (rights) =>
    call("roles/" + supervisorRole._id, admin, { name: "Unit Manager", rights }, "PATCH");
  expect((await assign([permission._id])).status).toBe(200);
  const path = "permissions/" + permission._id;
  expect((await call(path, admin, { ...input, actions: ["reports"] }, "PATCH")).status).toBe(409);
  expect(
    (await call("permissions", admin)).data.find((p) => p._id === permission._id).actions,
  ).toEqual(["review"]);
  expect((await call("requests/inbox", supervisor)).status).toBe(200);
  expect((await assign(["review"])).status).toBe(200);
  expect((await call(path, admin, undefined, "DELETE")).status).toBe(200);
});
test("department and division CRUD, validation, permissions, linked records and deletion guards", async () => {
  const root = "directory/divisions",
    sub = "directory/departments";
  const send = async (path, body, method) => (await call(path, admin, body, method)).status;
  const div = (name) => root + "?name=" + name,
    dept = (division, name) => sub + "?division=" + division + "&name=" + name;
  for (const token of [emp, supervisor, hr]) {
    expect((await call(root, token, { name: "Invalid" })).status).toBe(403);
    expect((await call(dept("Finance", "Treasury"), token, undefined, "DELETE")).status).toBe(403);
  }
  const rows = (await call(sub + "?division=Finance", admin)).data;
  expect(rows.map((x) => x.name)).toContain("Accounting");
  expect(rows.every((x) => x.division === "Finance")).toBe(true);
  expect(await send(root, { name: "Unit1" })).toBe(201);
  expect(await send(root, { name: " unit1 " })).toBe(409);
  expect(await send(sub, { name: "AdminTest", division: "Unit1" })).toBe(201);
  expect(await send(sub, { name: "admintest", division: "Finance" })).toBe(409);
  expect(await send(div("Unit1"), undefined, "DELETE")).toBe(409);
  expect(await send(div("Unit1"), { name: "Unit2" }, "PATCH")).toBe(200);
  const staff = {
    name: "HR Demo",
    email: "demohr@example.test",
    department: "AdminTest",
    role: "Employee",
    position: "HR Officer",
    active: true,
    password: randomUUID(),
    manager: employeeManager,
    regional: "Phnom Penh",
    branch: "*",
  };
  expect(await send("employees", { ...staff, division: "Finance" })).toBe(400);
  expect(await send("employees", { ...staff, division: "Unit2" })).toBe(201);
  expect(await send(dept("Unit2", "AdminTest"), undefined, "DELETE")).toBe(409);
  expect(
    await send("policies", {
      name: "Testing",
      division: "Unit2",
      department: "AdminTest",
      days: 1,
      steps: ["Unit Manager"],
    }),
  ).toBe(201);
  expect(
    await send(dept("Unit2", "AdminTest"), { name: "AdminNew", division: "Finance" }, "PATCH"),
  ).toBe(200);
  expect((await call("employees", admin)).data.find((x) => x.email === staff.email)).toMatchObject({
    division: "Finance",
    department: "AdminNew",
  });
  expect((await call("policies", admin)).data.find((x) => x.name === "Testing")).toMatchObject({
    division: "Finance",
    department: "AdminNew",
  });
  expect(await updateStaff({ ...staff, division: "Finance", department: "Accounting" })).toBe(200);
  expect(await send(dept("Finance", "AdminNew"), undefined, "DELETE")).toBe(409);
  expect(await send(sub, { division: "Unit2", name: "Temporary" })).toBe(201);
  expect(await send(dept("Unit2", "Temporary"), undefined, "DELETE")).toBe(200);
  expect(await send(div("Unit2"), undefined, "DELETE")).toBe(200);
  expect((await call("audit", admin)).data.some((r) => r.action === "Edit department")).toBe(true);
});
test("employee CRUD, secondary role permissions, membership, revocation and history protection", async () => {
  const role = (await call("roles", admin, { name: "Team Analytics", rights: ["reports"] })).data;
  const staff = {
    name: "Access Test",
    email: "access@example.test",
    position: "Analyst",
    active: true,
    roles: ["Employee", "Auditor", role.name],
    manager: employeeManager,
    department: "Design",
    regional: "Phnom Penh",
    branch: "Sen Sok",
    password: randomUUID(),
  };
  const create = (extra) => call("employees", admin, { ...staff, ...extra });
  expect((await create({ roles: [] })).status).toBe(400);
  expect((await create({ roles: ["Missing"] })).status).toBe(400);
  const { data, status } = await create();
  expect(status).toBe(201);
  expect((await create()).status).toBe(409);
  const path = "employees/" + data._id;
  const self = (await call("dashboard", admin)).data.me._id;
  expect((await call("employees/" + self, admin, undefined, "DELETE")).status).toBe(403);
  expect((await call(path, emp, staff, "PATCH")).status).toBe(403);
  expect((await call(path, emp, undefined, "DELETE")).status).toBe(403);
  expect((await call("roles", admin)).data.find((x) => x._id === role._id).members).toBe(1);
  expect((await call("roles/" + role._id, admin, undefined, "DELETE")).status).toBe(409);
  expect(
    (
      await call(
        "roles/" + role._id,
        admin,
        { name: "Analytics II", rights: ["terminal"] },
        "PATCH",
      )
    ).status,
  ).toBe(200);
  const sign = async (email) =>
    (await call("auth/login", null, { email, password: staff.password })).data.access;
  const token = await sign(staff.email);
  const me = (await call("dashboard", token)).data.me;
  expect(me.roles).toContain("Analytics II");
  expect(me.rights.sort()).toEqual(["audit", "reports", "terminal"]);
  const email = "access2@example.test";
  expect(
    (
      await call(
        path,
        admin,
        { ...staff, password: undefined, email, roles: ["Employee"], manager: employeeManager },
        "PATCH",
      )
    ).status,
  ).toBe(200);
  expect((await call("dashboard", token)).status).toBe(401);
  const token2 = await sign(email);
  expect((await call("audit", token2)).status).toBe(403);
  expect((await call(path, admin, undefined, "DELETE")).status).toBe(200);
  expect((await call("dashboard", token2)).status).toBe(401);
  expect((await call("employees", admin)).data.some((p) => p._id === data._id)).toBe(false);
  expect((await call(path, admin, staff, "PATCH")).status).toBe(404);
  expect(
    db(`collection('employees').findOne({_id:'${data._id}'},{projection:{active:1,archivedAt:1}})`),
  ).toMatchObject({ active: false, archivedAt: expect.any(String) });
});
test("secondary Unit Manager role routes corrections, inbox and decisions; direct reports prevent removal", async () => {
  const baseStaff = {
    name: "Unit Manager Test",
    email: "secondary@example.test",
    position: "Lead",
    active: true,
    roles: ["Employee", "Unit Manager"],
    manager: departmentHeadManager,
    department: "Design",
    regional: "Phnom Penh",
    branch: "Sen Sok",
    password: env.SEED_PASSWORD,
  };
  const manager = (await call("employees", admin, baseStaff)).data._id;
  const report = {
    ...baseStaff,
    name: "Report Test",
    manager,
    email: "report@example.test",
    roles: ["Employee"],
  };
  const child = (await call("employees", admin, report)).data._id;
  const lead = (await login("secondary")).access;
  const worker = (await login("report")).access;
  expect((await call("employees/" + manager, admin, undefined, "DELETE")).status).toBe(409);
  expect(await updateStaff({ ...baseStaff, roles: ["Employee"] })).toBe(409);
  const request = await call("requests", worker, {
    key: randomUUID(),
    policy: "",
    start: "2025-01-02",
    end: "2025-01-02",
    period: "Correction",
    clockIn: "08:00",
    clockOut: "17:00",
    note: "Attendance adjustment",
  });
  expect(request.status).toBe(201);
  expect((await call("requests/inbox", lead)).data.map((r) => r._id)).toContain(request.data._id);
  expect((await call("employees/" + child, admin, undefined, "DELETE")).status).toBe(409);
  expect(
    (
      await call("requests/" + request.data._id + "/action", lead, {
        action: "Reject",
        note: "Check the date",
      })
    ).data.status,
  ).toBe("Rejected");
});

test("directory access follows the System Administrator membership on multi-role employees", async () => {
  const staff = {
    name: "Directory test",
    email: "multiadmin@example.test",
    password: env.SEED_PASSWORD,
    roles: ["Employee", "Auditor"],
    manager: employeeManager,
    active: true,
    position: "Officer",
    department: "Design",
    regional: "Phnom Penh",
    branch: "*",
  };
  expect((await call("employees", admin, staff)).status).toBe(201);
  for (const allowed of [false, true]) {
    if (allowed)
      expect(await updateStaff({ ...staff, roles: [...staff.roles, "System Administrator"] })).toBe(
        200,
      );
    const token = (await login("multiadmin")).access;
    for (const url of ["directory", "directory/divisions", "directory/departments"])
      expect((await call(url, token)).status).toBe(allowed ? 200 : 403);
    const { org } = (await call("dashboard", token)).data;
    expect(!!org.divisions?.length).toBe(allowed);
    expect(!!org.regions?.length).toBe(allowed);
  }
});
