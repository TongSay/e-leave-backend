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
import { Actor, Db, isSystemAdministrator, permit, check } from "./database";
import { Me, secured } from "./auth";

class Name {
  @ApiProperty() @IsString() @MaxLength(100) name!: string;
}
class Branch extends Name {
  @ApiProperty() @IsString() @MaxLength(100) region!: string;
}
type Area = { name: string; branches: string[] };
export function clean(input: string) {
  const value = input.normalize("NFC").trim().replace(/\s+/gu, " ");
  check(
    value &&
      !/[\p{Cc}]/u.test(value) &&
      !["*", "all branches", "all departments", "នាយកដ្ឋានទាំងអស់", "សាខាទាំងអស់"].includes(
        value.toLowerCase(),
      ),
    "Enter a valid name",
  );
  return value;
}
export function unique(values: string[], name: string) {
  if (
    values.some((v) => v.normalize("NFKC").toLowerCase() === name.normalize("NFKC").toLowerCase())
  )
    throw new ConflictException("This name already exists");
}
function area(rows: Area[], name: string) {
  const found = rows.find((r) => r.name === name);
  if (!found) throw new NotFoundException("Region not found");
  return found;
}
@Injectable()
class DirectoryService {
  constructor(private db: Db) {}
  async read(a: Actor) {
    permit(isSystemAdministrator(a));
    const org = await this.db.m("organizations").findById(a.org, "regions");
    return org?.regions || [];
  }
  private write(a: Actor, action: string, note: string, change: (rows: Area[]) => Promise<void>) {
    permit(isSystemAdministrator(a));
    return this.db.tx(async () => {
      const rows = await this.db.lockDirectory(a.org);
      await change(rows);
      await this.db
        .m("organizations")
        .updateOne({ _id: a.org }, { $set: { regions: rows } }, { runValidators: true });
      await this.db.log(a, action, a.org, note);
      return rows;
    });
  }
  region(a: Actor, old?: Name, next?: Name) {
    return this.write(
      a,
      !old ? "Create region" : !next ? "Delete region" : "Edit region",
      [old?.name, next?.name].filter(Boolean).join(" → "),
      async (rows) => {
        const current = old ? area(rows, old.name) : undefined;
        const employees = this.db.m("employees");
        if (next) {
          const name = clean(next.name);
          unique(
            rows.filter((r) => r !== current).map((r) => r.name),
            name,
          );
          if (!current) {
            rows.push({ name, branches: [] });
            return;
          }
          await employees.updateMany(
            { archivedAt: null, org: a.org, regional: current.name },
            { $set: { regional: name } },
          );
          current.name = name;
        } else if (current) {
          if (current.branches.length)
            throw new ConflictException("Move or delete all branches first");
          if (await employees.exists({ archivedAt: null, org: a.org, regional: current.name }))
            throw new ConflictException("Reassign employees before deleting");
          rows.splice(rows.indexOf(current), 1);
        }
      },
    );
  }
  branch(a: Actor, old?: Branch, next?: Branch) {
    const note = [old, next]
      .filter(Boolean)
      .map((b) => `${b!.region} / ${b!.name}`)
      .join(" → ");
    return this.write(
      a,
      !old ? "Create branch" : !next ? "Delete branch" : "Edit branch",
      note,
      async (rows) => {
        const employees = this.db.m("employees");
        if (old) {
          const source = area(rows, old.region),
            i = source.branches.indexOf(old.name);
          if (i < 0) throw new NotFoundException("Branch not found");
          source.branches.splice(i, 1);
        }
        if (next) {
          const dest = area(rows, next.region),
            name = clean(next.name);
          unique(dest.branches, name);
          dest.branches.push(name);
          if (old)
            await employees.updateMany(
              { archivedAt: null, org: a.org, regional: old.region, branch: old.name },
              { $set: { regional: dest.name, branch: name } },
            );
        } else if (
          old &&
          (await employees.exists({
            archivedAt: null,
            org: a.org,
            regional: old.region,
            branch: old.name,
          }))
        )
          throw new ConflictException("Reassign employees before deleting");
      },
    );
  }
}
@ApiTags("Branch directory")
@secured()
@Controller("directory")
class DirectoryController {
  constructor(private service: DirectoryService) {}
  @Get() read(@Me() a: Actor) {
    return this.service.read(a);
  }
  @Post("regions") addRegion(@Me() a: Actor, @Body() next: Name) {
    return this.service.region(a, undefined, next);
  }
  @Patch("regions") renameRegion(@Me() a: Actor, @Query() old: Name, @Body() next: Name) {
    return this.service.region(a, old, next);
  }
  @Delete("regions") deleteRegion(@Me() a: Actor, @Query() old: Name) {
    return this.service.region(a, old);
  }
  @Post("branches") addBranch(@Me() a: Actor, @Body() next: Branch) {
    return this.service.branch(a, undefined, next);
  }
  @Patch("branches") editBranch(@Me() a: Actor, @Query() old: Branch, @Body() next: Branch) {
    return this.service.branch(a, old, next);
  }
  @Delete("branches") deleteBranch(@Me() a: Actor, @Query() old: Branch) {
    return this.service.branch(a, old);
  }
}
@Module({ providers: [DirectoryService], controllers: [DirectoryController] })
export class DirectoryModule {}
