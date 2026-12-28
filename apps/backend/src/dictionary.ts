import { models } from "./database";
// Derived from the registered models so index and required-field details stay current.
const refs: Record<string, string> = {
  org: "organizations._id",
  user: "employees._id",
  manager: "employees._id",
  assignee: "employees._id",
  policy: "leave_policies._id",
  request: "requests._id",
  challenge: "attendance_qr_challenges._id",
  role: "roles.name",
  roles: "roles.name",
  steps: "roles.name",
};
const sample: Record<string, unknown> = {
  org: "example",
  user: "staff-1",
  manager: "staff-2",
  assignee: "staff-2",
  role: "Employee",
  name: "Sample",
  email: "name@example.test",
  password: "<scrypt hash>",
  expires: "2026-12-31T00:00:00Z",
  status: "Pending",
  steps: ["Unit Manager"],
  action: "In",
  start: "2026-01-05",
  end: "2026-01-06",
  day: "2026-01-05",
  year: 2026,
  at: "08:00",
  period: "Full day",
  kind: "Annual Leave",
  key: "c98cc225-6869-4078-9ca2-87f02abbcdb1",
  mediaType: "image/jpeg",
};
export function dictionary() {
  return models.map(({ name, schema }) => {
    const example: Record<string, unknown> = {};
    const fields: Record<string, unknown> = {};
    schema.eachPath((key, path) => {
      const o = path.options;
      const type = path.instance;
      fields[key] = {
        type,
        required: !!o.required,
        ref: key === "request" && name === "audit_logs" ? "action-dependent entity id" : refs[key],
        maxLength: o.maxlength,
        min: o.min,
        index: o.index,
        expires: o.expires,
      };
      example[key] =
        name === "organizations" && key === "days"
          ? [1, 2, 3, 4, 5]
          : name === "organizations" && key === "start"
            ? "08:00"
            : name === "organizations" && key === "end"
              ? "17:00"
              : (sample[key] ??
                (
                  {
                    Boolean: true,
                    Number: 1,
                    Date: "2026-01-01T00:00:00Z",
                    Buffer: "<binary>",
                    Array: [],
                  } as Record<string, unknown>
                )[type] ??
                "example");
    });
    return {
      name,
      fields,
      example,
      indexes: schema.indexes(),
      timestamps: true,
      retention: ["refresh_tokens", "attendance_qr_challenges"].includes(name)
        ? "TTL at expires; sessions also deleted on revocation"
        : ["audit_logs", "leave_balance_transactions", "attendance_events"].includes(name)
          ? "Append only; no automatic purge"
          : "No automatic purge; configure retention before production",
    };
  });
}
