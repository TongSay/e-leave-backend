import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
} from "@nestjs/common";
import { ApiProperty, ApiPropertyOptional, ApiTags } from "@nestjs/swagger";
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";
import { Me, secured } from "./auth";
import { Actor, check, Db, permit } from "./database";

// These are the only operations that a role can receive. Administrative authority
// is intentionally not delegable through either a custom permission or a role.
const builtins = [
  ["review", "Approvals", "Review assigned leave and attendance requests"],
  ["policy", "Policies", "Manage leave policies and workflows"],
  ["department", "Department reports", "Read reports for your department"],
  ["reports", "Reports", "Read and export organization reports"],
  [
    "terminal",
    "System Administrator QR terminal",
    "Generate attendance QR codes (System Administrator only)",
  ],
  ["audit", "Audit log", "Read the organization audit log"],
].map(([key, name, description]) => ({
  _id: key,
  name,
  description,
  actions: [key],
  system: true,
}));
const codes = builtins.map((p) => p._id);
class PermissionInput {
  @ApiProperty() @IsString() @MaxLength(64) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(180) description?: string;
  @ApiProperty({ enum: codes, isArray: true })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(codes, { each: true })
  actions!: string[];
}
export function manageSecurity(actor: Actor) {
  permit(actor.role === "System Administrator" && actor.rights.includes("admin"));
}
function clean(name: string) {
  return name.normalize("NFKC").trim().replace(/\s+/gu, " ");
}
export async function workflowUses(db: Db, org: string, name: string) {
  return !!(
    (await db.m("leave_policies").exists({ org, steps: name })) ||
    (await db.m("organizations").exists({ _id: org, correction: name })) ||
    (await db.m("requests").exists({ org, status: "Pending", steps: name }))
  );
}
// Store the selected IDs separately from effective actions. Existing roles without
// grant IDs still use their original direct permissions until their next edit.
export async function effectiveActions(db: Db, org: string, grants: string[]): Promise<string[]> {
  const custom = grants.filter((id) => !codes.includes(id));
  const definitions = custom.length
    ? await db
        .m("permissions")
        .find({ org, _id: { $in: custom } }, "actions")
        .lean<{ _id: string; actions: string[] }[]>()
    : [];
  const lookup = new Map(definitions.map((p) => [p._id, p.actions]));
  check(
    custom.every((id) => lookup.has(id)),
    "Unknown permission",
  );
  const actions = [...new Set(grants.flatMap((id) => lookup.get(id) ?? [id]))];
  check(
    actions.every((x) => codes.includes(x)),
    "Unknown permission",
  );
  return actions;
}
@Injectable()
class Permissions {
  constructor(private db: Db) {}
  async list(a: Actor) {
    manageSecurity(a);
    const org = a.org;
    const [items, roles] = await Promise.all([
      this.db
        .m("permissions")
        .find({ org }, "name description actions")
        .sort({ name: 1 })
        .lean<any[]>(),
      this.db.m("roles").find({ org }, "name grants rights").lean<any[]>(),
    ]);
    return [...builtins, ...items.map((p) => ({ ...p, system: false }))].map((p) => ({
      ...p,
      roles: roles
        .filter((r) => (r.grants ?? r.rights).includes(p._id))
        .map((r) => r.name)
        .sort(),
    }));
  }
  private async custom(org: string, id: string) {
    if (codes.includes(id) || id === "admin")
      throw new ConflictException("Built-in permissions are protected");
    const record = await this.db.m("permissions").findOne({ _id: id, org });
    if (!record) throw new NotFoundException("Permission not found");
    return record;
  }
  save(a: Actor, b: PermissionInput, id?: string) {
    manageSecurity(a);
    const org = a.org,
      name = clean(b.name),
      key = name.toLowerCase();
    check(
      name.length > 0 &&
        name.length <= 64 &&
        /^[\p{L}\p{N}][\p{L}\p{M}\p{N} &()_./-]*$/u.test(name),
      "Enter a valid permission name",
    );
    return this.db.tx(async () => {
      await this.db.lockDirectory(org);
      const previous = id ? await this.custom(org, id) : null;
      if (
        [
          "admin",
          "system administrator",
          "full access",
          ...codes,
          ...builtins.map((p) => p.name.toLowerCase()),
        ].includes(key) ||
        (await this.db.m("permissions").exists({ org, key, ...(id ? { _id: { $ne: id } } : {}) }))
      )
        throw new ConflictException("Permission name already exists");
      const fields = { name, key, description: b.description?.trim() || "", actions: b.actions };
      const before = previous ? `${previous.name} [${previous.actions.join(", ")}] → ` : "";
      const p = previous
        ? await previous.set(fields).save()
        : await this.db.add("permissions", { org, ...fields });
      // The same organization lock serializes permission changes, role grants and policy edits.
      if (previous) {
        const assigned = await this.db.m("roles").find({ org, grants: id });
        for (const role of assigned) {
          permit(role.name !== "System Administrator");
          const rights = await effectiveActions(this.db, org, role.grants);
          if (!rights.includes("review") && (await workflowUses(this.db, org, role.name)))
            throw new ConflictException("This permission is required for approvals");
          role.rights = rights;
          await role.save();
        }
      }
      await this.db.log(
        a,
        previous ? "Edit permission" : "Create permission",
        p._id,
        `${before}${name} [${b.actions.join(", ")}]`,
      );
      return {
        _id: p._id,
        name,
        description: fields.description,
        actions: b.actions,
        system: false,
      };
    });
  }
  remove(a: Actor, id: string) {
    manageSecurity(a);
    const org = a.org;
    return this.db.tx(async () => {
      await this.db.lockDirectory(org);
      const p = await this.custom(org, id);
      if (await this.db.m("roles").exists({ org, grants: id }))
        throw new ConflictException("Unassign this permission from all roles before deleting");
      await this.db.m("permissions").deleteOne({ _id: id, org });
      await this.db.log(a, "Delete permission", id, p.name);
      return { ok: true };
    });
  }
}
@secured()
@ApiTags("Permissions")
@Controller("permissions")
class PermissionController {
  constructor(private service: Permissions) {}
  @Get() list(@Me() a: Actor) {
    return this.service.list(a);
  }
  @Post() create(@Me() a: Actor, @Body() b: PermissionInput) {
    return this.service.save(a, b);
  }
  @Patch(":id") edit(@Me() a: Actor, @Param("id") id: string, @Body() b: PermissionInput) {
    return this.service.save(a, b, id);
  }
  @Delete(":id") remove(@Me() a: Actor, @Param("id") id: string) {
    return this.service.remove(a, id);
  }
}
@Module({ providers: [Permissions], controllers: [PermissionController] })
export class PermissionsModule {}
