import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Injectable,
} from "@nestjs/common";
import { ApiProperty, ApiTags } from "@nestjs/swagger";
import { ArrayUnique, IsArray, IsString, MaxLength } from "class-validator";
import { Actor, Db, check, permit, roles } from "./database";
import { Me, secured } from "./auth";
import { effectiveActions, manageSecurity, workflowUses } from "./permissions";
class RoleInput {
  @ApiProperty() @IsString() @MaxLength(64) name!: string;
  @ApiProperty({ type: [String], description: "Permission IDs from GET /permissions" })
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  rights!: string[];
}
const admin = "System Administrator";
function normalize(name: string) {
  return name.normalize("NFKC").trim().replace(/\s+/gu, " ");
}
@Injectable()
class RoleService {
  constructor(private db: Db) {}
  async list(a: Actor) {
    manageSecurity(a);
    const records = await this.db
      .m("roles")
      .find({ org: a.org })
      .sort({ createdAt: 1 })
      .lean<any[]>();
    const counts = await this.db
      .m("employees")
      .aggregate([
        { $match: { org: a.org, archivedAt: null } },
        { $project: { names: { $ifNull: ["$roles", ["$role"]] } } },
        { $unwind: "$names" },
        { $group: { _id: "$names", count: { $sum: 1 } } },
      ]);
    return records.map((r) => ({
      _id: r._id,
      name: r.name,
      rights: r.grants ?? r.rights,
      system: Object.hasOwn(roles, r.name),
      members: counts.find((c) => c._id === r.name)?.count || 0,
    }));
  }
  private async find(org: string, id: string) {
    const item = await this.db.m("roles").findOne({ org, _id: id });
    if (!item) throw new NotFoundException("Role not found");
    permit(item.name !== admin);
    return item;
  }
  save(a: Actor, b: RoleInput, id?: string) {
    manageSecurity(a);
    const org = a.org,
      name = normalize(b.name);
    check(
      name.length > 0 &&
        name.length <= 64 &&
        /^[\p{L}\p{N}][\p{L}\p{M}\p{N} &()_\-./]*$/u.test(name),
      "Enter a valid role name",
    );
    return this.db.tx(async () => {
      await this.db.lockDirectory(org);
      const resolved = await effectiveActions(this.db, org, b.rights);
      const current = id ? await this.find(org, id) : null;
      const existing = await this.db.m("roles").find({ org }, "name");
      if (
        existing.some((r) => r._id !== id && normalize(r.name).toLowerCase() === name.toLowerCase())
      )
        throw new ConflictException("Role name already exists");
      if (!current) {
        const role = await this.db.add("roles", { org, name, rights: resolved, grants: b.rights });
        await this.db.log(
          a,
          "Create role",
          role._id,
          `${name}: ${b.rights.join(", ")}`.slice(0, 500),
        );
        return role;
      }
      const before = current.name;
      if (name !== before && Object.hasOwn(roles, before))
        throw new ConflictException("Built-in role names are protected");
      if (!resolved.includes("review") && (await workflowUses(this.db, org, before)))
        throw new ConflictException("This role is required for approvals");
      if (name !== before) {
        await this.db
          .m("employees")
          .updateMany({ org, archivedAt: null, role: before }, { $set: { role: name } });
        await this.db
          .m("employees")
          .updateMany({ org, archivedAt: null, roles: before }, { $set: { "roles.$": name } });
        // Update live references while preserving completed workflow history.
        for (const model of ["leave_policies", "requests"]) {
          await this.db
            .m(model)
            .updateMany(
              { org, steps: before, ...(model === "requests" ? { status: "Pending" } : {}) },
              { $set: { "steps.$[step]": name } },
              { arrayFilters: [{ step: before }] },
            );
        }
        await this.db
          .m("organizations")
          .updateOne(
            { _id: org, correction: before },
            { $set: { "correction.$[step]": name } },
            { arrayFilters: [{ step: before }] },
          );
      }
      const previous = (current.grants ?? current.rights).join(", ");
      current.name = name;
      current.rights = resolved;
      current.grants = b.rights;
      await current.save();
      await this.db.log(
        a,
        "Edit role",
        id,
        `${before} [${previous}] → ${name} [${b.rights.join(", ")}]`.slice(0, 500),
      );
      return current;
    });
  }
  remove(a: Actor, id: string) {
    manageSecurity(a);
    const org = a.org;
    return this.db.tx(async () => {
      await this.db.lockDirectory(org);
      const role = await this.find(org, id);
      if (Object.hasOwn(roles, role.name))
        throw new ConflictException("Built-in roles cannot be deleted");
      if (
        await this.db
          .m("employees")
          .exists({ org, archivedAt: null, $or: [{ role: role.name }, { roles: role.name }] })
      )
        throw new ConflictException("Reassign employees before deleting");
      if (await workflowUses(this.db, org, role.name))
        throw new ConflictException("This role is required for approvals");
      await this.db.m("roles").deleteOne({ org, _id: id });
      await this.db.log(a, "Delete role", id, role.name);
      return { ok: true };
    });
  }
}
@secured()
@ApiTags("Roles")
@Controller("roles")
class RoleController {
  constructor(private service: RoleService) {}
  @Get() list(@Me() a: Actor) {
    return this.service.list(a);
  }
  @Post() create(@Me() a: Actor, @Body() body: RoleInput) {
    return this.service.save(a, body);
  }
  @Patch(":id") edit(@Me() a: Actor, @Param("id") id: string, @Body() body: RoleInput) {
    return this.service.save(a, body, id);
  }
  @Delete(":id") remove(@Me() a: Actor, @Param("id") id: string) {
    return this.service.remove(a, id);
  }
}
@Module({ controllers: [RoleController], providers: [RoleService] })
export class RolesModule {}
