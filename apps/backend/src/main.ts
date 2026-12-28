import "reflect-metadata";
import {
  Module,
  Controller,
  Get,
  ValidationPipe,
  HttpException,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { NestFactory, APP_GUARD } from "@nestjs/core";
import { FastifyAdapter, NestFastifyApplication } from "@nestjs/platform-fastify";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import { ThrottlerModule, ThrottlerGuard } from "@nestjs/throttler";
import helmet from "@fastify/helmet";
import { MongooseModule } from "@nestjs/mongoose";
import { Database, Db } from "./database";
import { AuthModule } from "./auth";
import { RequestsModule } from "./requests";
import { AttendanceModule } from "./attendance";
import { PermissionsModule } from "./permissions";
import { PlatformModule } from "./platform";
import { RolesModule } from "./roles";
import { DepartmentsModule } from "./departments";
import { DirectoryModule } from "./directory";
import { WorkspaceModule } from "./workspace";
@Controller()
class Health {
  constructor(private db: Db) {}
  @Get("health") health() {
    return { ok: true };
  }
  @Get("ready") async ready() {
    if (!this.db.conn.db || !(await this.db.conn.db.admin().command({ hello: 1 })).setName)
      throw new ServiceUnavailableException();
    return { ok: true };
  }
}
@Module({
  imports: [
    MongooseModule.forRoot(process.env.MONGO_URI!),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 300 }]),
    Database,
    AuthModule,
    RequestsModule,
    AttendanceModule,
    WorkspaceModule,
    DirectoryModule,
    DepartmentsModule,
    RolesModule,
    PermissionsModule,
    PlatformModule,
  ],
  controllers: [Health],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
class App {}
async function start() {
  if ((process.env.JWT_SECRET || "").length < 32) throw Error("Set JWT_SECRET");
  const app = await NestFactory.create<NestFastifyApplication>(
    App,
    new FastifyAdapter({ logger: { level: "warn" }, bodyLimit: 1550000 }),
  );
  await app.register(helmet as any, {
    contentSecurityPolicy: {
      directives: { "script-src": ["'self'", "'unsafe-inline'"] },
    },
  });
  app.enableCors({ origin: (process.env.ORIGINS || "").split(",") });
  app.setGlobalPrefix("api/v1");
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters({
    catch(e: any, host) {
      const status =
        e instanceof HttpException
          ? e.getStatus()
          : e.code === 11000
            ? 409
            : e.name === "ValidationError"
              ? 400
              : 500;
      const message =
        e instanceof HttpException
          ? (e.getResponse() as any)?.message || e.message
          : status === 409
            ? "Already exists"
            : status === 400
              ? "Invalid input"
              : "Internal error";
      if (status === 500) Logger.error(JSON.stringify({ name: e.name, code: e.code }));
      host.switchToHttp().getResponse().status(status).send({ status, message });
    },
  });
  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle("E-Leave Management System")
      .setVersion("1")
      .addBearerAuth()
      .build(),
  );
  SwaggerModule.setup("api/docs", app, doc);
  await app.listen(Number(process.env.PORT || 3000), process.env.BIND || "127.0.0.1");
}
start();
