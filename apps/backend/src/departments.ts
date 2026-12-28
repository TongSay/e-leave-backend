import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ApiProperty, ApiTags } from "@nestjs/swagger";
import { IsString, MaxLength } from "class-validator";
import { Actor, Db, isSystemAdministrator, check, permit } from "./database";
import { Me, secured } from "./auth";
import { clean, unique } from "./directory";

class Name {
  @ApiProperty() @IsString() @MaxLength(100) name!: string;
}
class Department extends Name {
  @ApiProperty() @IsString() @MaxLength(100) division!: string;
}
type Division = { name: string; departments: string[] };
function find(rows: Division[], name: string) {
  const d = rows.find((r) => r.name === name);
  if (!d) throw new NotFoundException("Division not found");
  return d;
}
export async function divisions(db: Db, org: string): Promise<Division[]> {
  const record = await db
    .m("organizations")
    .findById(org, "divisions")
    .lean<{ divisions: Division[] }>();
  check(record, "Organization not found");
  return record.divisions || [];
}
@Injectable()
class Units {
  constructor(private db: Db) {}
  read(a: Actor) {
    permit(isSystemAdministrator(a));
    return divisions(this.db, a.org);
  }
  private write(
    a: Actor,
    action: string,
    note: string,
    change: (rows: Division[]) => Promise<void>,
  ) {
    permit(isSystemAdministrator(a));
    return this.db.tx(async () => {
      await this.db.lockDirectory(a.org);
      const rows = await this.read(a);
      await change(rows);
      await this.db
        .m("organizations")
        .updateOne({ _id: a.org }, { $set: { divisions: rows } }, { runValidators: true });
      await this.db.log(a, action, a.org, note);
      return rows;
    });
  }
  private async unused(org: string, scope: { division: string } | { department: string }) {
    if (await this.db.m("employees").exists({ archivedAt: null, org, ...scope }))
      throw new ConflictException("Reassign employees before deleting");
    if (await this.db.m("leave_policies").exists({ org, ...scope }))
      throw new ConflictException("This assignment is used by a leave policy");
    if (
      "department" in scope &&
      (await this.db.m("requests").exists({ org, ...scope, status: "Pending" }))
    )
      throw new ConflictException("This department has pending requests");
  }
  division(a: Actor, old?: Name, next?: Name) {
    return this.write(
      a,
      !old ? "Create division" : !next ? "Delete division" : "Edit division",
      [old?.name, next?.name].filter(Boolean).join(" → "),
      async (rows) => {
        const current = old ? find(rows, old.name) : undefined;
        if (next) {
          const name = clean(next.name);
          unique(
            rows.filter((x) => x !== current).map((x) => x.name),
            name,
          );
          if (!current) {
            rows.push({ name, departments: [] });
            return;
          }
          for (const collection of ["employees", "leave_policies"])
            await this.db.m(collection).updateMany(
              {
                org: a.org,
                division: current.name,
                ...(collection === "employees" ? { archivedAt: null } : {}),
              },
              { $set: { division: name } },
            );
          current.name = name;
        } else if (current) {
          if (current.departments.length)
            throw new ConflictException("Move or delete all departments first");
          await this.unused(a.org, { division: current.name });
          rows.splice(rows.indexOf(current), 1);
        }
      },
    );
  }
  department(a: Actor, old?: Department, next?: Department) {
    const note = [old, next]
      .filter(Boolean)
      .map((x) => `${x!.division} / ${x!.name}`)
      .join(" → ");
    return this.write(
      a,
      !old ? "Create department" : !next ? "Delete department" : "Edit department",
      note,
      async (rows) => {
        const org = a.org;
        if (old) {
          const source = find(rows, old.division),
            index = source.departments.indexOf(old.name);
          if (index < 0) throw new NotFoundException("Department not found");
          source.departments.splice(index, 1);
        }
        if (!next && old) {
          await this.unused(org, { department: old.name });
          return;
        }
        if (!next) return;
        const dest = find(rows, next.division),
          name = clean(next.name);
        // Department-scoped reports and approval routes use the organization-wide name.
        unique(
          rows.flatMap((x) => x.departments),
          name,
        );
        dest.departments.push(name);
        if (!old) return;
        const scope = { org, department: old.name };
        await this.db
          .m("employees")
          .updateMany(
            { ...scope, archivedAt: null },
            { $set: { division: dest.name, department: name } },
          );
        await this.db
          .m("requests")
          .updateMany({ ...scope, status: "Pending" }, { $set: { department: name } });
        await this.db
          .m("leave_policies")
          .updateMany({ ...scope, division: old.division }, { $set: { division: dest.name } });
        await this.db.m("leave_policies").updateMany(scope, { $set: { department: name } });
      },
    );
  }
}
@ApiTags("Department")
@secured()
@Controller("directory")
class UnitsController {
  constructor(private service: Units) {}
  @Get("divisions") list(@Me() a: Actor) {
    return this.service.read(a);
  }
  @Get("departments") async departments(@Me() a: Actor, @Query("division") division?: string) {
    const rows = await this.service.read(a);
    return (division ? [find(rows, division)] : rows).flatMap((d) =>
      d.departments.map((name) => ({ division: d.name, name })),
    );
  }
  @Post("divisions") addDivision(@Me() a: Actor, @Body() next: Name) {
    return this.service.division(a, undefined, next);
  }
  @Patch("divisions") editDivision(@Me() a: Actor, @Query() old: Name, @Body() next: Name) {
    return this.service.division(a, old, next);
  }
  @Delete("divisions") deleteDivision(@Me() a: Actor, @Query() old: Name) {
    return this.service.division(a, old);
  }
  @Post("departments") addDepartment(@Me() a: Actor, @Body() next: Department) {
    return this.service.department(a, undefined, next);
  }
  @Patch("departments") editDepartment(
    @Me() a: Actor,
    @Query() old: Department,
    @Body() next: Department,
  ) {
    return this.service.department(a, old, next);
  }
  @Delete("departments") deleteDepartment(@Me() a: Actor, @Query() old: Department) {
    return this.service.department(a, old);
  }
}
@Module({ controllers: [UnitsController], providers: [Units] })
export class DepartmentsModule {}
