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
import { IsBoolean, IsEmail, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { randomUUID } from "node:crypto";
import { Actor, Db, check, hash, permit, roles } from "./database";
import { Me, secured } from "./auth";
import { sanitizeImage } from "./files";

const configuredPlatformAdmins = () =>
  new Set(
    (process.env.PLATFORM_ADMIN_EMAILS || "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
export function isPlatformAdmin(actor: Pick<Actor, "email">) {
  return !!actor.email && configuredPlatformAdmins().has(actor.email.toLowerCase());
}
function platformOnly(actor: Actor) {
  permit(isPlatformAdmin(actor));
}
class CreateOrganization {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(120) site!: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(100) region!: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(100) branch!: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(100) division!: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(100) department!: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(100) adminName!: string;
  @ApiProperty() @IsEmail() @MaxLength(254) adminEmail!: string;
  @ApiProperty() @IsString() @MinLength(12) @MaxLength(128) adminPassword!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1500000) brandLogo?: string;
}
class EditOrganization {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(120) site?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() active?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1500000) brandLogo?: string;
}
@Injectable()
class Organizations {
  constructor(private db: Db) {}
  async list(actor: Actor) {
    platformOnly(actor);
    const [organizations, counts] = await Promise.all([
      this.db.m("organizations").find({}).sort({ createdAt: 1, name: 1 }).lean<any[]>(),
      this.db
        .m("employees")
        .aggregate([
          { $match: { archivedAt: null } },
          { $group: { _id: "$org", count: { $sum: 1 } } },
        ]),
    ]);
    return organizations.map((organization) => ({
      _id: organization._id,
      name: organization.name,
      brandLogo: organization.brandLogo,
      site: organization.site,
      active: organization.active !== false,
      deletedAt: organization.deletedAt,
      createdAt: organization.createdAt,
      members: counts.find((row) => row._id === organization._id)?.count || 0,
    }));
  }
  create(actor: Actor, body: CreateOrganization) {
    platformOnly(actor);
    const clean = (value: string) => value.normalize("NFC").trim().replace(/\s+/gu, " ");
    const name = clean(body.name),
      site = clean(body.site),
      region = clean(body.region),
      branch = clean(body.branch),
      division = clean(body.division),
      department = clean(body.department),
      adminName = clean(body.adminName),
      adminEmail = body.adminEmail.trim().toLowerCase();
    check(!/[\p{Cc}]/u.test(name + site + region + branch + division + department + adminName));
    return this.db.tx(async () => {
      if (await this.db.m("employees").exists({ email: adminEmail }))
        throw new ConflictException("Email already in use");
      const id = randomUUID(),
        logo = body.brandLogo
          ? "data:image/jpeg;base64," + (await sanitizeImage(body.brandLogo)).toString("base64")
          : undefined;
      await this.db.add("organizations", {
        _id: id,
        org: id,
        name,
        brandLogo: logo,
        site,
        terminal: branch,
        active: true,
        start: "08:00",
        end: "17:00",
        days: [1, 2, 3, 4, 5],
        holidays: [],
        correction: ["Unit Manager"],
        regions: [{ name: region, branches: [branch] }],
        divisions: [{ name: division, departments: [department] }],
      });
      for (const [role, rights] of Object.entries(roles))
        await this.db.add("roles", { org: id, name: role, rights });
      const admin = await this.db.add("employees", {
        org: id,
        name: adminName,
        email: adminEmail,
        password: await hash(body.adminPassword),
        role: "System Administrator",
        roles: ["System Administrator"],
        department,
        division,
        regional: region,
        branch,
        position: "System Administrator",
        active: true,
      });
      await this.audit(actor, "Create organization", id, `${name} · admin ${admin.email}`);
      return { _id: id, name, site, active: true, adminEmail: admin.email };
    });
  }
  async edit(actor: Actor, id: string, body: EditOrganization) {
    platformOnly(actor);
    return this.db.tx(async () => {
      const organization = await this.db.m("organizations").findOne({ _id: id });
      if (!organization) throw new NotFoundException("Organization not found");
      if (organization.deletedAt) throw new ConflictException("Restore this organization first");
      const set: Record<string, unknown> = {},
        unset: Record<string, ""> = {};
      if (body.name !== undefined) {
        const name = body.name.normalize("NFC").trim().replace(/\s+/gu, " ");
        check(name.length >= 2 && !/[\p{Cc}]/u.test(name));
        set.name = name;
      }
      if (body.site !== undefined) {
        const site = body.site.normalize("NFC").trim().replace(/\s+/gu, " ");
        check(site.length >= 2 && !/[\p{Cc}]/u.test(site));
        set.site = site;
      }
      if (body.active !== undefined) set.active = body.active;
      if (body.brandLogo !== undefined) {
        if (body.brandLogo)
          set.brandLogo =
            "data:image/jpeg;base64," + (await sanitizeImage(body.brandLogo)).toString("base64");
        else unset.brandLogo = "";
      }
      check(Object.keys(set).length + Object.keys(unset).length > 0, "No changes supplied");
      await this.db.m("organizations").updateOne(
        { _id: id },
        {
          ...(Object.keys(set).length ? { $set: set } : {}),
          ...(Object.keys(unset).length ? { $unset: unset } : {}),
        },
        { runValidators: true },
      );
      await this.audit(
        actor,
        "Edit organization",
        id,
        Object.keys(set).join(", ") || "Remove logo",
      );
      return { ok: true };
    });
  }
  async archive(actor: Actor, id: string) {
    platformOnly(actor);
    return this.db.tx(async () => {
      const organization = await this.db.m("organizations").findOne({ _id: id });
      if (!organization) throw new NotFoundException("Organization not found");
      if (organization.deletedAt) throw new ConflictException("Organization is already archived");
      await this.db
        .m("organizations")
        .updateOne({ _id: id }, { $set: { active: false, deletedAt: new Date() } });
      await this.db.m("refresh_tokens").deleteMany({ org: id });
      await this.audit(actor, "Archive organization", id, organization.name);
      return { ok: true };
    });
  }
  async restore(actor: Actor, id: string) {
    platformOnly(actor);
    return this.db.tx(async () => {
      const organization = await this.db
        .m("organizations")
        .findOne({ _id: id, deletedAt: { $exists: true } });
      if (!organization) throw new NotFoundException("Archived organization not found");
      await this.db
        .m("organizations")
        .updateOne({ _id: id }, { $unset: { deletedAt: "" }, $set: { active: false } });
      await this.audit(actor, "Restore organization", id, organization.name);
      return { ok: true };
    });
  }
  private audit(actor: Actor, action: string, id: string, note: string) {
    return this.db.add("audit_logs", {
      org: actor.org,
      user: actor._id,
      action,
      request: id,
      note: note.slice(0, 500),
    });
  }
}
@secured()
@ApiTags("Platform organizations")
@Controller("platform/organizations")
class OrganizationController {
  constructor(private service: Organizations) {}
  @Get() list(@Me() actor: Actor) {
    return this.service.list(actor);
  }
  @Post() create(@Me() actor: Actor, @Body() body: CreateOrganization) {
    return this.service.create(actor, body);
  }
  @Patch(":id") edit(@Me() actor: Actor, @Param("id") id: string, @Body() body: EditOrganization) {
    return this.service.edit(actor, id, body);
  }
  @Delete(":id") archive(@Me() actor: Actor, @Param("id") id: string) {
    return this.service.archive(actor, id);
  }
  @Post(":id/restore") restore(@Me() actor: Actor, @Param("id") id: string) {
    return this.service.restore(actor, id);
  }
}
@Module({ controllers: [OrganizationController], providers: [Organizations] })
export class PlatformModule {}
