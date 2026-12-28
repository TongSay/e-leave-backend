import {
  Body,
  Controller,
  Post,
  Injectable,
  Module,
  Global,
  UnauthorizedException,
  ExecutionContext,
  createParamDecorator,
  UseGuards,
} from "@nestjs/common";
import { JwtModule, JwtService } from "@nestjs/jwt";
import { Throttle } from "@nestjs/throttler";
import { IsString, MaxLength, MinLength, IsEmail } from "class-validator";
import { ApiBearerAuth, ApiProperty } from "@nestjs/swagger";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { Db, hash, Actor, permit, roles } from "./database";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
export const Me = createParamDecorator((_, ctx) => ctx.switchToHttp().getRequest().actor);
export function secured(): ClassDecorator {
  return (target) => {
    UseGuards(Session)(target);
    ApiBearerAuth()(target);
  };
}
class Login {
  @ApiProperty() @IsEmail() email!: string;
  @ApiProperty() @IsString() @MaxLength(128) password!: string;
}
class Refresh {
  @ApiProperty() @IsString() refresh!: string;
}
class Change {
  @ApiProperty() @IsString() current!: string;
  @ApiProperty() @IsString() @MinLength(12) @MaxLength(128) password!: string;
}
@Injectable()
export class Session {
  constructor(
    readonly db: Db,
    private jwt: JwtService,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    let payload;
    try {
      payload = this.jwt.verify(req.headers.authorization?.split(" ")[1]);
    } catch {
      throw new UnauthorizedException();
    }
    const u = await this.db
      .m("employees")
      .findOne({ _id: payload.sub, active: true, version: payload.v })
      .lean<any>();
    if (!u) throw new UnauthorizedException();
    if (!(await this.db.m("organizations").exists({ _id: u.org, deletedAt: { $exists: false } })))
      throw new UnauthorizedException();
    if (
      !(await this.db.m("refresh_tokens").exists({
        _id: payload.sid,
        user: u._id,
        expires: { $gt: new Date() },
      }))
    )
      throw new UnauthorizedException();
    delete u.password;
    delete u.version;
    const roles: string[] = u.roles?.length ? u.roles : [u.role];
    const records = await this.db.m("roles").find({ org: u.org, name: { $in: roles } });
    req.actor = { ...u, roles, rights: [...new Set(records.flatMap((r) => r.rights))] };
    return true;
  }
  async issue(u: any) {
    if (!u?.active) throw new UnauthorizedException();
    if (!(await this.db.m("organizations").exists({ _id: u.org, deletedAt: { $exists: false } })))
      throw new UnauthorizedException();
    const refresh = randomBytes(48).toString("base64url");
    const t = await this.db.add("refresh_tokens", {
      user: u._id,
      org: u.org,
      digest: digest(refresh),
      expires: new Date(Date.now() + 7 * 86400000),
    });
    return {
      refresh,
      access: this.jwt.sign({ sub: u._id, v: u.version, sid: t._id }, { expiresIn: "15m" }),
    };
  }
  async verify(password: string, u: any) {
    const h = await hash(password, u?.password.split(":")[0]);
    if (!u || !timingSafeEqual(Buffer.from(h), Buffer.from(u.password)))
      throw new UnauthorizedException();
  }
}
@Controller("auth")
@Throttle({ default: { limit: 20, ttl: 60000 } })
class AuthController {
  constructor(
    private s: Session,
    private db: Db,
  ) {}
  @Post("login") async login(@Body() b: Login) {
    const u = await this.db.m("employees").findOne({ email: b.email.toLowerCase() });
    await this.s.verify(b.password, u);
    return this.s.issue(u);
  }
  @Post("demo") async demo(@Body("role") role: string) {
    permit(
      process.env.DEMO === "true" &&
        process.env.NODE_ENV !== "production" &&
        Object.hasOwn(roles, role),
    );
    return this.s.issue(
      await this.db.m("employees").findOne({
        org: "sample",
        role,
        email: /@example\.test$/,
      }),
    );
  }
  @Post("refresh") refresh(@Body() b: Refresh) {
    return this.db.tx(async () => {
      const token = await this.db.m("refresh_tokens").findOneAndDelete({
        digest: digest(b.refresh),
        expires: { $gt: new Date() },
      });
      if (!token) throw new UnauthorizedException();
      return this.s.issue(await this.db.m("employees").findById(token.user));
    });
  }
  @Post("logout") async logout(@Body() b: Refresh) {
    await this.db.m("refresh_tokens").deleteOne({ digest: digest(b.refresh) });
    return { ok: true };
  }
  @Post("password") @ApiBearerAuth() @UseGuards(Session) async password(
    @Me() a: Actor,
    @Body() b: Change,
  ) {
    return this.db.tx(async () => {
      const u = await this.db.m("employees").findById(a._id);
      await this.s.verify(b.current, u);
      await this.db
        .m("employees")
        .updateOne(
          { _id: a._id },
          { $set: { password: await hash(b.password) }, $inc: { version: 1 } },
        );
      await this.db.m("refresh_tokens").deleteMany({ user: a._id });
      await this.db.log(a, "password");
      return { ok: true };
    });
  }
}
@Global()
@Module({
  imports: [JwtModule.register({ secret: process.env.JWT_SECRET })],
  providers: [Session],
  controllers: [AuthController],
  exports: [Session, JwtModule],
})
export class AuthModule {}
