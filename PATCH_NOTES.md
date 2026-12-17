# CONNECT AI security patch notes

This archive is based on the uploaded `connect-ai-project (1).zip`. The existing UI and feature structure were preserved.

## Changes made

1. Added `supabase/migrations/20261217000003_tenant_safe_user_provisioning.sql`.
   - Replaces the default-organization signup trigger.
   - A new auth user receives an application profile only when trusted server-side `app_metadata.organization_id` names an existing organization.
   - User-editable `raw_user_meta_data` is not used for organization or role assignment.
2. Updated `supabase/functions/admin-create-user/index.ts`.
   - Admin-created users receive the authenticated administrator's organization in server-controlled `app_metadata` before the profile trigger runs.
   - The requested role is still applied by the admin function after profile creation.
3. Updated Hindsight Retain and Recall handling.
   - New retained memories are tagged with the trusted `organization_id` from the authenticated profile.
   - Recall requires an organization ID and returns only results whose Hindsight metadata contains that exact organization ID.
   - Legacy Hindsight memories without this tag are excluded (fail closed) until they are safely re-retained/re-ingested.
4. Disabled Hindsight Reflect in both the Supabase Edge Function and preview server.
   - The current shared-bank Reflect API path has no enforced organization filter in this codebase. It now returns a clear temporary-unavailable response rather than risk cross-organization disclosure.

## Important deployment steps

- This patch has NOT been deployed and does NOT change the live site.
- Review and apply the new migration to the intended Supabase project only after backing up and reviewing the database state.
- Redeploy the changed Supabase Edge Functions after applying the migration.
- Verify admin-created users receive the intended organization and ordinary public sign-ups receive no profile.
- Re-retain existing organization records so their Hindsight memories receive `metadata.organization_id`. Old untagged memories will not appear in Recall.
- Do not enable Hindsight Reflect for multi-organization production until a per-organization bank strategy or provider-side tenant filter is implemented and tested.
- Existing profiles already assigned to the default organization are not automatically moved by this migration. Review existing accounts and organization assignments separately before launch.

## Validation limitation

The archive was integrity-checked. A full `npm run build` could not complete in this environment because `npm ci` timed out and left incomplete dependency/type packages; TypeScript reported missing ambient type packages before reaching a meaningful project typecheck. No live Supabase, Netlify, Gemini, or Hindsight service was contacted. Treat this patch as prepared but not production-certified.
