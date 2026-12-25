// NTUT Drone Club - Cloudflare Worker entry point.
// Each *-routes.js module answers the paths it owns and returns null for the rest;
// this file applies the cross-origin check, tries the modules in turn and maps
// thrown errors to HTTP responses.
import { PasswordResetRequiredError } from './auth.js';
import { OrgError } from './org.js';
import { ReportError } from './finance-reports.js';
import { RegulationRuleError } from './regulation-rules.js';
import { FormValidationError, FormServiceError } from './forms.js';
import { MeetingError } from './meetings.js';
import { MessageError } from './messages.js';
import { FileError } from './files.js';
import { EventError } from './events.js';
import { FlightError } from './flight-store.js';
import { PayloadTooLargeError, readJsonLimited } from './request.js';
import { ValidationError } from './validation.js';
import { takeAttempt, giveBackAttempt, sessionUser, listUsers } from './session.js';
import { REGULATIONS_KEY } from './kv-keys.js';
import { readRecords, RecordStoreBusyError } from './record-store.js';
import { handlePageRequest } from './page-routes.js';
import { handleAuthRequest, loginPageResponse } from './auth-routes.js';
import { handleCmsRequest } from './cms-routes.js';
import { handleFinanceRequest } from './finance-routes.js';
import { handleMemberRequest } from './member-routes.js';
import { handleEquipmentRequest } from './equipment-routes.js';
import { handleRegulationRequest, parseRegulations } from './regulation-routes.js';
import { handleFormRequest, formStore, withAiQuota, aiDailyLimit } from './form-routes.js';
import { handleDesktopRequest } from './desktop-routes.js';
import { handleAiRequest, generateClubReport } from './ai-routes.js';
import { handleMeetingRequest } from './meeting-routes.js';
import { handleClassRequest } from './class-routes.js';
import { handleMessageRequest } from './message-routes.js';
import { handlePushRequest } from './push-routes.js';
import { handleFileRequest } from './file-routes.js';
import { handleDriveRequest } from './drive-routes.js';
import { handleBackupRequest, runBackupRecorded, BACKUP_CRON } from './backup.js';
import { handleEventRequest, runEventReminders, EVENT_REMINDER_CRON } from './event-routes.js';
import { equipmentStoreRequest } from './equipment-store.js';
import { handleLoanRequest, remindOverdueLoans } from './loan-routes.js';
import { handleFlightRequest, runCertReminders } from './flight-routes.js';
import { handleOrgRequest } from './org-routes.js';
import { handleFinanceReportRequest } from './finance-report-routes.js';
export { EquipmentStore } from './equipment-store.js';
export { FormStore } from './form-store.js';
export { MeetingStore } from './meetings.js';
export { ClassStore } from './classes.js';
export { MessageStore } from './messages.js';
export { EventStore } from './events.js';
export { SiteStore } from './site-store.js';
export { FlightStore } from './flight-store.js';
export { FileStore } from './file-store.js';
export { OrgStore } from './org-store.js';
export { RecordStore } from './record-store.js';

// Cloudflare numbers weekdays 1-7 starting on Sunday, so '1' would be Sunday; MON is unambiguous.
const WEEKLY_REPORT_CRON = '0 1 * * MON';
const LOAN_REMINDER_CRON = '0 18 * * *';

// Scripts only load from files on this site and from Cloudflare Turnstile: no inline
// <script> blocks and no inline handler attributes, so text that slips past escaping
// cannot run as script. Pages declare handlers with data-on-click etc. (public/actions.js);
// tests/csp.test.js fails if an inline handler or inline script comes back.
// The policy also blocks plugins, <base> hijacking, framing, cross-origin form posts
// and fetch() to other origins.
export const CONTENT_SECURITY_POLICY = [
    "default-src 'self'",
    "script-src 'self' https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' https: data:",
    "connect-src 'self'",
    // Drive and Docs previews in the file library (/preview pages of files the club linked).
    'frame-src https://challenges.cloudflare.com https://drive.google.com https://docs.google.com',
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
].join('; ');

function addSecurityHeaders(response, request) {
    const headers = new Headers(response.headers);
    if (!headers.has('Content-Security-Policy')) headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('X-Frame-Options', 'DENY');
    if (!headers.has('Referrer-Policy')) headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (new URL(request.url).protocol === 'https:') headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// What the AI routes and the weekly report need from this module.
const aiDeps = {
    sessionUser, readJsonLimited, withAiQuota, formStore, equipmentStoreRequest, aiDailyLimit, takeAttempt, giveBackAttempt,
    readRegulations: async env => parseRegulations(await env.DRONE_DB.get(REGULATIONS_KEY)),
    listUsers, readMembers: env => readRecords(env, 'members')
};

// Tried in order; the first module that recognises the path answers.
const ROUTES = [
    handlePageRequest,
    handleAuthRequest,
    handleOrgRequest,
    (request, env) => handleAiRequest(request, env, aiDeps),
    (request, env) => handleMeetingRequest(request, env, aiDeps),
    (request, env) => handleClassRequest(request, env, aiDeps),
    (request, env, ctx) => handleMessageRequest(request, env, aiDeps, ctx),
    (request, env, ctx) => handlePushRequest(request, env, ctx, aiDeps),
    (request, env) => handleEventRequest(request, env, aiDeps),
    (request, env) => handleFlightRequest(request, env, aiDeps),
    handleCmsRequest,
    handleFinanceRequest,
    handleFinanceReportRequest,
    handleFileRequest,
    handleDriveRequest,
    handleEquipmentRequest,
    handleLoanRequest,
    handleMemberRequest,
    handleRegulationRequest,
    handleFormRequest,
    handleDesktopRequest,
    handleBackupRequest
];

export default {
    async fetch(request, env, ctx) {
        const response = await handleRequest(request, env, ctx);
        return addSecurityHeaders(response, request);
    },
    // Cron triggers (wrangler.toml): Monday 01:00 UTC builds the weekly club report and posts it to
    // REPORT_WEBHOOK_URL; daily 19:00 UTC (03:00 Taipei) backs up to R2; daily 18:00 UTC (02:00 Taipei)
    // reminds about overdue equipment loans; daily 12:00 UTC (20:00 Taipei) sends day-before event
    // reminders and certificate-expiry reminders (they share one trigger to stay within the free plan's
    // cron limit).
    async scheduled(controller, env, ctx) {
        const log = label => error => console.error(label, error?.message || String(error));
        const cron = controller?.cron;
        if (cron === BACKUP_CRON) ctx.waitUntil(runBackupRecorded(env).catch(log('Backup failed')));
        else if (cron === WEEKLY_REPORT_CRON) ctx.waitUntil(generateClubReport(env, aiDeps, { trigger: 'cron' }).catch(log('Weekly report failed')));
        else if (cron === LOAN_REMINDER_CRON) ctx.waitUntil(remindOverdueLoans(env).catch(log('Overdue loan reminder failed')));
        else if (cron === EVENT_REMINDER_CRON) {
            ctx.waitUntil(runEventReminders(env).catch(log('Event reminders failed')));
            ctx.waitUntil(runCertReminders(env, aiDeps).catch(log('Certificate reminders failed')));
        } else console.error('Unknown cron trigger', cron);
    }
};

async function handleRequest(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    try {
        // SameSite cookies are the first CSRF barrier; reject explicit cross-origin
        // browser writes as a second barrier for every state-changing route.
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
            const origin = request.headers.get('Origin');
            const fetchSite = request.headers.get('Sec-Fetch-Site');
            let originIsForeign = false;
            if (origin) {
                try { originIsForeign = new URL(origin).origin !== url.origin; }
                catch { originIsForeign = true; }
            }
            if (originIsForeign || fetchSite === 'cross-site') return Response.json({ error: '跨來源請求已拒絕' }, { status: 403 });
        }

        for (const route of ROUTES) {
            const response = await route(request, env, ctx);
            if (response) return response;
        }

        return new Response('Not Found', { status: 404 });
    } catch (e) {
        if (e instanceof PayloadTooLargeError) return Response.json({ error: e.message }, { status: 413 });
        if (e instanceof ValidationError || e instanceof FormValidationError || e instanceof RegulationRuleError) return Response.json({ error: e.message }, { status: 400 });
        if (e instanceof FormServiceError) return Response.json({ error: e.message }, { status: e.status });
        if (e instanceof MeetingError) return Response.json({ error: e.message }, { status: e.status });
        if (e instanceof FileError) return Response.json({ error: e.message }, { status: e.status });
        if (e instanceof ReportError) return Response.json({ error: e.message }, { status: e.status });
        if (e instanceof OrgError) return Response.json({ error: e.message }, { status: e.status });
        if (e instanceof FlightError) return Response.json({ error: e.message }, { status: e.status });
        if (e instanceof MessageError) return Response.json({ error: e.message }, { status: e.status });
        if (e instanceof EventError) return Response.json({ error: e.message }, { status: e.status });
        if (e instanceof RecordStoreBusyError) return Response.json({ error: e.message }, { status: e.status });
        if (e instanceof PasswordResetRequiredError) {
            if (path === '/api/login') {
                return loginPageResponse(env, e.message, 409);
            }
            return Response.json({ error: e.message }, { status: 409 });
        }
        console.error('Worker request failed', { path, method, error: e?.message || String(e) });
        return Response.json({ error: '伺服器內部錯誤' }, { status: 500 });
    }
}
