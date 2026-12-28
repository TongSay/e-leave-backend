# MASTER AI PROJECT PROMPT

## Enterprise E-Leave Management & Built-in Attendance System

### 1. Your Role

Act as a Principal Software Architect, Senior Full-Stack Developer, Mobile Application Developer, Database Architect, UI/UX Designer, QA Engineer, and DevOps Engineer.

Your responsibility is to design, implement, test, and deliver a complete, professional, enterprise-grade E-Leave Management and Built-in Attendance System.

Do not produce documentation only. Generate a complete, runnable project with real application functionality.

### 2. Project Objective

Build a modern E-Leave Management System that enables employees to:

- Submit and manage leave requests.
- View leave balances and leave history.
- Follow multi-level approval workflows.
- Check in and check out using QR code scanning.
- View personal attendance records.
- Submit attendance correction requests.
- Receive notifications about leave and attendance activities.
- Access dashboards and reports based on permissions.

The system must support responsive web access and native Android and iOS applications.

### 3. Mandatory Technology Stack

Use the latest stable, production-ready versions available at implementation time.

Do not blindly install the newest version of each package. Verify compatibility between all frameworks, libraries, runtime versions, and native build tools.

#### Frontend — Ionic Framework with Vue

- Ionic Framework: latest stable 9.x or newer stable major if officially released.
- Ionic Vue: latest stable compatible version.
- Vue.js 3.5+ or latest compatible stable Vue 3.
- TypeScript: latest stable compatible version.
- Vite: latest stable compatible version.
- Capacitor: latest stable compatible major version.
- Pinia for state management.
- TanStack Query for server-state management where appropriate.
- Vue Router for navigation.
- Ionicons, rendered with Ionic's `IonIcon` component.
- Vue I18n for English and Khmer localization.
- Axios or an appropriate typed HTTP client.
- Vitest for unit testing.
- Playwright for web end-to-end testing.

Use Ionic Framework's Ionic Vue components and built-in theming as the only UI system. Build screens and interactive elements with Ionic components; do not add Tailwind CSS, other styling frameworks, third-party UI component libraries, headless UI kits, or custom HTML/CSS widgets as substitutes. App-specific Vue components are allowed when composed from Ionic components.

Use one shared Ionic Vue application to support:

1. Responsive web application.
2. Android application using Capacitor.
3. iOS application using Capacitor.

Do not introduce Nuxt or a second frontend framework unless a documented technical requirement justifies it.

#### Backend — NestJS

- Node.js: latest suitable LTS version officially supported by the selected NestJS release.
- NestJS: latest stable major version.
- Fastify platform adapter.
- TypeScript.
- REST API with `/api/v1` versioning.
- Swagger / OpenAPI documentation.
- Mongoose integration using `@nestjs/mongoose`.
- JWT authentication with refresh-token rotation.
- Role-Based Access Control (RBAC).
- Class Validator and Class Transformer.
- Centralized exception handling.
- Structured logging.
- Rate limiting and security middleware.
- Jest for unit and integration testing.

Use a Modular Monolith architecture. Organize the backend into independent business modules with clear boundaries. Do not implement microservices at this stage.

#### Database — MongoDB Only

- MongoDB Server: latest stable production release.
- Mongoose: latest stable version compatible with the selected Node.js and MongoDB versions.
- MongoDB transactions where supported and appropriate.
- Schema validation and indexes.
- Aggregation pipelines for reports and dashboards.
- Soft deletion only where business rules require it.

MongoDB is the only application database.

Use Mongoose as the only persistence layer for application data. Do not introduce any other database, ORM, or persistence layer. Use Mongoose models, schemas, repositories, and services consistently.

### 4. Version Verification and Dependency Management

Before generating the project:

1. Check the official release information for Ionic, Vue, Capacitor, NestJS, Node.js, MongoDB, and Mongoose.
2. Confirm that all selected versions are stable production releases, not alpha, beta, nightly, preview, or release-candidate builds.
3. Verify peer dependencies and supported Node.js versions.
4. Verify Android and iOS native build requirements.
5. Verify compatibility of Vite, TypeScript, and all frontend plugins.
6. Keep exact selected dependency versions in the package manifests and report the versions and verification date in the final response.
7. Pin exact dependency versions in the package manifests and commit the lockfile.
8. Do not use wildcard versions such as `*`.
9. Do not upgrade dependencies independently when doing so would break compatibility.
10. Report any package that must use an older supported version because of compatibility constraints in the final response.

Use pnpm workspaces for monorepo dependency management.

Do not require a private Nexus registry or any proprietary package repository. Use publicly accessible official package registries.

### 5. Architecture and Project Structure

Create a pnpm workspace monorepo with two deployable applications:

- `apps/frontend`: one Ionic Vue application built with Vite and Capacitor. It serves the responsive web app and the Android and iOS apps from the same frontend codebase.
- `apps/backend`: one NestJS modular monolith using the Fastify adapter. It exposes the versioned REST API and owns all business rules, authorization, and MongoDB access.

The frontend must communicate with the backend only through the typed API client over HTTP. Never connect to MongoDB or access server secrets from the frontend. Keep modules cohesive and dependencies flowing toward their owning application; do not introduce circular dependencies or microservices.

Keep shared packages small and framework-neutral. Share API contracts and reusable TypeScript types where useful, but do not share backend persistence models or business logic with the frontend. The backend remains the source of truth for validation, permissions, and business rules.

Suggested structure:

```text
e-leave-management/
├── apps/
│   ├── frontend/
│   │   ├── src/
│   │   │   ├── assets/
│   │   │   ├── components/
│   │   │   ├── composables/
│   │   │   ├── layouts/
│   │   │   ├── pages/
│   │   │   │   ├── auth/
│   │   │   │   ├── dashboard/
│   │   │   │   ├── leave/
│   │   │   │   ├── approvals/
│   │   │   │   ├── attendance/
│   │   │   │   └── administration/
│   │   │   ├── router/
│   │   │   ├── services/
│   │   │   ├── stores/
│   │   │   ├── i18n/
│   │   │   ├── theme/
│   │   │   ├── types/
│   │   │   ├── App.vue
│   │   │   └── main.ts
│   │   ├── public/
│   │   ├── capacitor.config.ts
│   │   ├── package.json
│   │   └── vite.config.ts
│   └── backend/
│       ├── src/
│       │   ├── common/
│       │   ├── config/
│       │   ├── database/
│       │   ├── modules/
│       │   │   ├── auth/
│       │   │   ├── users/
│       │   │   ├── employees/
│       │   │   ├── organization/
│       │   │   ├── leave-types/
│       │   │   ├── leave-policies/
│       │   │   ├── leave-balances/
│       │   │   ├── leave-requests/
│       │   │   ├── approvals/
│       │   │   ├── attendance/
│       │   │   ├── notifications/
│       │   │   ├── reports/
│       │   │   ├── audit/
│       │   │   └── settings/
│       │   ├── app.module.ts
│       │   └── main.ts
│       ├── test/
│       └── package.json
├── packages/
│   ├── api-contracts/
│   ├── api-client/
│   ├── eslint-config/
│   └── tsconfig/
├── infrastructure/
│   ├── docker/
│   └── scripts/
├── docker-compose.yml
├── pnpm-workspace.yaml
├── package.json
├── .env.example
└── .gitignore
```

Within each NestJS feature module, keep controllers, DTOs, services, Mongoose schemas, and module providers together. Keep shared guards, filters, interceptors, pipes, and configuration in appropriate common or platform modules. Register each feature through the root NestJS application module.

The Ionic Vue app should organize screens by business feature, use Vue Router for navigation, Pinia for client state, and the typed API client for backend requests. Build reusable app-specific components from Ionic components and keep platform-specific Capacitor integrations isolated behind services or composables.

Use environment-specific configuration without committing secrets. Keep local development, testing, and production build commands at the workspace root where practical. You may adjust the suggested tree to match implementation needs, but preserve the Ionic Vue / NestJS separation and the architecture boundaries above.

### 6. Business and Functional Requirements

Implement the following business modules:

#### Authentication and Authorization

- Login and logout.
- Access and refresh tokens.
- Password change and reset.
- User account management.
- Role-based and organization-scoped permissions.
- Session and token revocation.

#### Employee and Organization Management

- Employee profiles.
- Divisions, departments, regionals, branches, teams, and positions.
- Unit Manager and reporting relationships.
- Sample reporting chain: Employee → Unit Manager → Department Head → Division Head → CEO.
- Employee status and employment information.
- Platform-level organization CRUD, enable/disable, and archive/restore, restricted to an environment-configured platform administrator allowlist.
- Present platform organization management and organization-level settings together on one Organization(s) page rather than separate navigation pages.
- Organization display name and logo branding.
- Organization creation provisions its first organization-scoped System Administrator and an initial region, branch, division, and department.
- Disabling an organization preserves sign-in and read access but pauses new leave submissions and attendance scans; archiving blocks sign-in while retaining records.
- Configurable organizational hierarchy.

#### Leave Management

- Annual leave.
- Sick leave.
- Sick Leave may be requested for past working days within the current calendar year; other leave types may not be backdated.
- Maternity leave.
- Paternity leave.
- Personal leave.
- Special leave.
- Compassionate leave.
- Unpaid leave.
- Configurable additional leave types.

Support configurable entitlements, accrual, carry-forward, expiry, holidays, working days, half-day leave, hourly leave, attachments, and leave balance calculations.

Do not invent actual company leave entitlements. Store policy values as configurable administrative settings.

Maintain an immutable leave balance transaction ledger.

#### Approval Workflow

Implement configurable multi-level approval:

For leave requests, route by the requester's highest applicable role in this order:

- Employee → Unit Manager → Department Head → HR Department Head.
- Unit Manager → Department Head → HR Department Head.
- Department Head → HR Department Head → CEO.

“HR Department Head” is a distinct role and can be assigned alongside another role. Assign `srey@example.test` both Department Head and HR Department Head; do not use a separate HR leave-approval permission. When roles overlap, choose the most senior applicable path, with HR Department Head taking precedence; an HR Department Head requester routes directly to CEO. Follow actual manager links for the standard hierarchy: an Employee's first approver is their assigned Unit Manager, and the next Department Head is that Unit Manager's assigned manager; a Unit Manager routes to their assigned Department Head. Do not substitute a same-department role holder for an assigned reporting-line manager. Preserve configured policy workflows for other requester roles and configured attendance-correction workflows.

Allow workflow configuration by:

- Department.
- Division.
- Leave type.
- Employee group.
- Organizational hierarchy.

Support approve, reject, return for correction, cancel, withdraw, resubmit, delegate, reassign, and escalate.

Prevent self-approval unless an explicitly authorized business rule allows it.

Record every approval action in the audit log.

#### Built-in Attendance

Attendance must be developed as a native module of this system, not as an integration dependency on an existing external attendance platform.

Implement:

- QR code generation and scanning.
- Check-in and check-out.
- Attendance sites and terminals.
- Work schedules and shifts.
- Late arrival and early departure.
- Missing check-in/check-out detection.
- Attendance history.
- Attendance correction requests.
- Attendance exception management.
- Attendance reporting.
- Approved-leave reconciliation.

Security requirements:

- Branch QR challenges stay active until manually replaced by a System Administrator.
- Server-side timestamp validation.
- Replay protection.
- Duplicate scan prevention.
- Idempotent scan processing.
- Authorized site and terminal validation.
- Generate a persistent terminal QR challenge for a selected branch within the user's own organization; when a new code is manually generated for that branch, replace the previous one. Require scanning employees to match that organization, region, and branch.
- Keep the QR Code page in Workspace for all roles; only an organization-scoped System Administrator may generate short-lived branch attendance QR codes, while employees of all roles may scan them through Attendance.
- A generated QR remains usable and unchanged until the System Administrator manually generates a replacement for that branch; never auto-regenerate or expire the active branch QR.
- Optional geolocation only when approved by privacy policy.
- Secure handling of offline scan queues if offline support is implemented.

Raw attendance events must be append-only. Corrections must create new records and preserve original events.

#### Notifications

- In-app notifications.
- Leave submission and approval notifications.
- Rejection and return notifications.
- Attendance exception notifications.
- On a successful employee attendance scan, notify that employee's assigned Unit Manager; on a Unit Manager scan, notify that manager's assigned Department Head. Follow assigned manager links and do not substitute another role holder.
- Configurable notification preferences.
- Read/unread status.

#### Dashboard and Reports

Provide role-specific dashboards, leave summaries, attendance summaries, approval workload, employee reports, department reports, and export capabilities.

### 7. User Roles and Permissions

Implement configurable RBAC with organization-level data scope.

Initial roles:

- Employee.
- Unit Manager.
- Department Head.
- Division Head.
- CEO.
- HR Officer.
- HR Department Head.
- HR Manager.
- Attendance Officer.
- System Administrator.
- Auditor.
- Executive.

Enforce permissions in the backend. Frontend visibility controls must never be treated as the only security mechanism.

### 8. Database Design

Create Mongoose schemas and indexes for all required entities.

Include, at minimum:

- users
- employees
- organizations
- regionals
- branches
- divisions
- departments
- teams
- positions
- roles
- permissions
- role_assignments
- leave_types
- leave_policies
- employee_policy_assignments
- leave_balance_accounts
- leave_balance_transactions
- leave_requests
- leave_attachments
- approval_workflow_templates
- approval_workflow_instances
- approval_steps
- approval_delegations
- holiday_calendars
- holidays
- work_schedules
- employee_schedule_assignments
- attendance_sites
- attendance_terminals
- attendance_qr_challenges
- attendance_events
- attendance_daily_summaries
- attendance_correction_requests
- attendance_reconciliation_jobs
- refresh_tokens
- notifications
- notification_preferences
- audit_logs
- system_settings
- file_metadata
- idempotency_records

For each collection, document:

- Field names and types.
- Required and optional fields.
- Validation rules.
- Relationships and references.
- Indexes and uniqueness constraints.
- Timestamps.
- Retention and deletion rules.
- Example documents.

Use appropriate MongoDB transaction strategies for operations that require atomic updates. Do not assume transactions are available in every deployment mode; configure and document a replica-set-capable local and production environment where transactions are required.

### 9. API Requirements

Implement REST APIs using `/api/v1`.

Include:

- Authentication APIs.
- Employee and organization APIs.
- Leave type and policy APIs.
- Leave balance APIs.
- Leave request APIs.
- Approval APIs.
- Attendance QR and scan APIs.
- Attendance correction APIs.
- Notification APIs.
- Dashboard and reporting APIs.
- Audit APIs.
- Administration APIs.
- Health and readiness endpoints.

Requirements:

- DTO validation.
- Consistent response structure.
- Consistent error format.
- Pagination, filtering, and sorting.
- Authentication and permission requirements.
- Idempotency for critical operations.
- Swagger/OpenAPI documentation.
- Appropriate HTTP status codes.

### 10. UI/UX Requirements

Build a polished, modern E-Leave Management System UI using Ionic Vue components and Ionic's built-in theming. The result should feel like a cohesive, production-ready HR application, not an uncustomized starter template. Use Ionic's `IonIcon` component with Ionicons for icons.

Create a consistent visual hierarchy with clear page titles, readable typography, comfortable spacing, restrained color use, and consistent Ionic component styling across all screens. Use Ionic theme variables and platform-appropriate Ionic patterns; do not introduce another styling or component framework. Keep layouts clean and focused so leave balances, request status, approval actions, and attendance information are easy to scan.

Use KB PRASAC Bank's official primary brand color as the E-Leave system's Ionic primary theme color, supported by neutral surfaces and accessible complementary accents. Verify exact color values against official public brand materials rather than guessing; use the bank's colors for inspiration only and do not copy its logo or branded assets.

Make the experience responsive and touch-friendly, adapting navigation and content layout appropriately for desktop, tablet, and mobile. Provide role-appropriate dashboards and navigation, with prominent common actions and concise summaries. Use clear visual states for pending, approved, rejected, and cancelled requests, while preserving accessible text labels and sufficient contrast.

Provide a light/dark appearance mode switch built with Ionic components and Ionic's theme support. Follow the device preference by default, allow users to override it, and persist their choice across app restarts. Ensure both modes maintain readable contrast and consistent styling across web, Android, and iOS.

Support:

- Desktop.
- Tablet.
- Mobile.
- Android.
- iOS.

Include:

- Login.
- Employee dashboard.
- Leave application form.
- Leave balance and history.
- Approval inbox.
- Approval details.
- QR attendance scanner.
- Check-in/check-out screen.
- Attendance history.
- Attendance correction form.
- Employee management.
- Organization management.
- Leave policy administration.
- Workflow administration.
- Reports.
- Notifications.
- System settings.
- Appearance mode switch (light, dark, and system default).

Use accessible Ionic components, clear validation, loading states, empty states, confirmation dialogs, and error handling. Maintain consistent interaction patterns and provide feedback for user actions; avoid clutter, decorative UI that obscures work tasks, and generic placeholder screens.

Implement English and Khmer localization. Do not hard-code user-facing text in components.

Use Ionic components for all UI controls and interactions. Ensure that camera permissions, QR scanning, safe areas, keyboard behavior, and native navigation work correctly on mobile.

### 11. Security and Non-Functional Requirements

Implement:

- Secure password hashing.
- JWT access-token and refresh-token lifecycle.
- RBAC and organization-level authorization.
- Input validation and sanitization.
- Secure HTTP headers.
- CORS configuration.
- Rate limiting.
- Secure file uploads.
- Sensitive data protection.
- Audit logging.
- QR replay protection.
- Protection against duplicate requests.
- Appropriate MongoDB indexes.
- Structured application logs.
- Health checks.
- Error monitoring hooks.
- Backup and restore procedures.

Define measurable performance and reliability requirements. Do not invent compliance certifications or claim compliance without evidence.

### 12. Testing Requirements

Implement:

- Backend unit tests.
- Backend integration tests.
- API tests.
- Frontend component tests.
- Frontend unit tests.
- Web end-to-end tests.
- Mobile testing strategy.
- Authentication and authorization tests.
- Leave balance calculation tests.
- Approval workflow tests.
- Attendance QR security tests.
- Duplicate and replay scan tests.
- Database validation and index tests.
- Localization tests.
- Accessibility tests.

Include realistic test data and seed scripts.

Critical business rules must have automated tests.

### 13. Docker and Local Development

Provide Docker Compose configuration for:

- MongoDB.
- Backend.
- Any additional local infrastructure that is genuinely required.

The project must run locally without a private registry, paid cloud service, or external attendance system.

Provide:

- `.env.example`.
- Database initialization.
- Seed data.
- Development commands.
- Production build commands.
- API documentation URL.
- Web application URL.
- Android and iOS build instructions.

Use environment variables for all secrets and environment-specific settings.

### 14. Single Source of Requirements

This master prompt is the sole project requirements document. Do not create additional project-specific Markdown files, including a README, separate specifications, plans, or version reports. Keep this prompt unchanged unless explicitly asked to edit it. Provide setup and execution instructions in the final response. Keep API documentation available through Swagger/OpenAPI.

### 15. Implementation Rules

- Use this prompt as the requirements source before writing application code; do not assume there are other requirements documents.
- Identify contradictions, missing information, and assumptions.
- Do not invent company-specific HR policies.
- Do not implement fake or hard-coded approval workflows.
- Do not use mock functionality for core business operations.
- Do not generate pseudocode instead of working implementation.
- Do not leave core features as TODO placeholders.
- Do not expose sensitive employee information to unauthorized users.
- Use MongoDB exclusively as the application database; do not introduce another database or persistence layer.
- Do not introduce microservices.
- Do not depend on an external attendance platform.
- Do not claim a build or test succeeded unless it was actually executed successfully.

When requirements are ambiguous, state assumptions in the final response and make behavior configurable where appropriate. Ask before making consequential business-policy decisions.

### 16. Execution Plan

Work in the following phases:

**Phase 1 — Requirements and Architecture**

- Review this prompt.
- Validate technology versions.
- Resolve architectural conflicts.
- Plan implementation without creating a separate planning document.

**Phase 2 — Project Foundation**

- Create pnpm monorepo.
- Configure Ionic Vue.
- Configure Capacitor.
- Configure NestJS with Fastify.
- Configure MongoDB and Mongoose.
- Configure shared TypeScript packages.
- Configure Docker Compose.

**Phase 3 — Core Backend**

- Implement authentication.
- Implement users and organization.
- Implement RBAC.
- Implement leave policies and balances.
- Implement leave requests and approvals.
- Implement attendance.
- Implement notifications and reports.

**Phase 4 — Frontend**

- Implement authentication screens.
- Implement employee features.
- Implement leave management.
- Implement approval management.
- Implement QR attendance.
- Implement administration.
- Implement dashboards and reports.
- Implement English and Khmer.

**Phase 5 — Mobile**

- Configure Android and iOS through Capacitor.
- Integrate camera and QR scanning.
- Implement native permissions and platform-specific behavior.
- Verify mobile navigation and responsiveness.

**Phase 6 — Quality Assurance**

- Run linting.
- Run type checking.
- Run unit and integration tests.
- Run web E2E tests.
- Build the web application.
- Verify Android and iOS build readiness.
- Fix errors before delivery.

**Phase 7 — Final Delivery**

- Provide complete source code.
- Provide Docker configuration.
- Provide seed data.
- Provide setup instructions.
- Provide actual test and build results.
- List known limitations and any remaining work honestly.

### 17. Final Acceptance Criteria

The project is accepted only when:

1. The monorepo installs using pnpm.
2. MongoDB starts and the backend connects successfully.
3. The NestJS API starts successfully.
4. Swagger documentation is available.
5. Ionic Vue web application builds and runs.
6. Capacitor Android and iOS projects are configured.
7. Authentication and authorization work.
8. Leave policies and balances work.
9. Multi-level approvals work.
10. QR attendance works with security validation.
11. English and Khmer localization work.
12. Critical business rules have automated tests.
13. Docker Compose supports local development.
14. Setup and execution instructions are provided in the final response.
15. No critical functionality is replaced by mock data or placeholder code.

**Important:** Prioritize correctness, maintainability, security, compatibility, and a genuinely runnable application over generating large amounts of code quickly.
