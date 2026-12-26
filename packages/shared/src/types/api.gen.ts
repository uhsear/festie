// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
//
// GENERATED FILE — do not edit by hand.
// Source: lib/openapi.ts (request contracts derived from lib/schemas.ts Zod).
// Regenerate: `npm run gen:api-types`. CI git-diffs this file to catch drift.
//
// Pure type module (zero runtime imports) so @festie/shared can re-export these
// to BOTH web and React Native without dragging in any server runtime dep.

export type paths = {
    "/api/v1/account/discord-sharing": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Whether the signed-in user lets the Discord bot show their picks (/clash) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Consent state */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            enabled?: boolean;
                        };
                    };
                };
                /** @description Not signed in */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        /** Allow or stop the Discord bot showing the signed-in user's picks. Allowing needs a linked Discord account. */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        copyVersion?: string;
                        enabled: boolean;
                    };
                };
            };
            responses: {
                /** @description New consent state */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            enabled?: boolean;
                        };
                    };
                };
                /** @description Not signed in */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Discord is not linked */
                409: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/bulk/archive-festivals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Soft-delete festivals in bulk; the path name is older than the archive feature */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Results */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/bulk/deactivate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Bulk deactivate users */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        userIds: string[];
                    };
                };
            };
            responses: {
                /** @description Results */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/env": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Environment label for the admin header band */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description { label: string | null } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List every non-deleted festival, drafts included */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Festival list items plus { published, updatedAt } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a festival, draft or published, with its publish checklist */
        get: {
            parameters: {
                query?: {
                    depth?: number;
                };
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description The full festival plus { publishedAt, updatedByUsername, checklist } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}/announcements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the announcements of a festival (newest 20) and its audience size */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description { festivalName, recipients, announcements } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Send or schedule an announcement to everyone who joined the festival */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        body: string;
                        /**
                         * @default home
                         * @enum {string}
                         */
                        screen?: "home" | "map" | "timeline" | "picks" | "festival-mode" | "crew";
                        /** Format: date-time */
                        sendAt?: string;
                        /** @enum {string} */
                        severity: "info" | "urgent";
                        title: string;
                    };
                };
            };
            responses: {
                /** @description { announcement, recipients } */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid body, or sendAt not in the next 14 days */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The festival is a draft */
                409: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The festival already has 3 announcements within an hour of that time */
                429: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}/announcements/{announcementId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Cancel a scheduled announcement, or take down the banner of a sent one */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    announcementId: string;
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description { announcement } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Announcement not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}/archive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Archive a festival now: it leaves the main list and becomes read-only, nothing is deleted */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description { id, archivedAt } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}/days-announcement": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Dry run for Announce days: acts with a day, who would hear, who gets no email */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description { festivalName, actsWithDay, actsTotal, recipients, audience, emailRecipients, emailCut, emailOff, reason? } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Send the days announcement push, inbox row and email to followers and profile holders */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description { queued: true, recipients, emailRecipients } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description No act has a day, or everyone has already heard */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The festival is a draft, or its set times are already out */
                409: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}/impact": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Count who loses access if the festival is deleted */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description { profiles, crews, picks } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}/import-lineup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Commit a lineup import */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        /** @default true */
                        createMissing?: boolean;
                        /** @default false */
                        moveDays?: boolean;
                        rows: {
                            artist: string;
                            artistId?: string;
                            date?: string;
                            day?: string;
                            displayName?: string;
                            endTime?: string;
                            facebook?: string;
                            instagram?: string;
                            link?: string;
                            row: number;
                            setId?: string;
                            soundcloud?: string;
                            spotify?: string;
                            stage?: string;
                            stageColor?: string;
                            startTime?: string;
                            tiktok?: string;
                            twitter?: string;
                            website?: string;
                        }[];
                        /** @default false */
                        skipSpotify?: boolean;
                        /** @default false */
                        updateExisting?: boolean;
                    };
                };
            };
            responses: {
                /** @description { committed: false, plan } when the plan has errors, else { committed: true, result, plan } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid import payload */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}/import-lineup/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Preview a lineup import (writes nothing) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        /** @default true */
                        createMissing?: boolean;
                        /** @default false */
                        moveDays?: boolean;
                        rows: {
                            artist: string;
                            artistId?: string;
                            date?: string;
                            day?: string;
                            displayName?: string;
                            endTime?: string;
                            facebook?: string;
                            instagram?: string;
                            link?: string;
                            row: number;
                            setId?: string;
                            soundcloud?: string;
                            spotify?: string;
                            stage?: string;
                            stageColor?: string;
                            startTime?: string;
                            tiktok?: string;
                            twitter?: string;
                            website?: string;
                        }[];
                        /** @default false */
                        skipSpotify?: boolean;
                        /** @default false */
                        updateExisting?: boolean;
                    };
                };
            };
            responses: {
                /** @description Import plan: row statuses, counts, new stages and days, problems */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}/imports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Lineup import history (newest 20) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description { festivalName, imports } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}/imports/{importId}/undo": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Undo the newest lineup import */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                    importId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Removed, restored and kept sets */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not the newest import */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Import not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}/lineup-announcement": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Count who a lineup announcement would reach */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description { festivalName, recipients, followers, priorAttendees, matchedFestivalNames, emailRecipients, emailCut, emailOff } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Send the lineup announcement push and email */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description { queued: true, recipients } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description No one to notify */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}/publish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Publish a draft festival */
        post: {
            parameters: {
                query?: {
                    review?: "1";
                };
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description { publishedAt, checklist } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description PUBLISH_BLOCKED: the checklist has a todo item (error.checklist). CONFLICT: review=1 and no review request is waiting */
                409: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Restore a deleted festival */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description { id, published } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description This festival is not in Deleted. */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}/time-releases": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Release panel: per date timed and total sets, claim state, recipient ceiling and preview title */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description { festivalName, canSend, recipientsNow, emailRecipients, emailCut, emailOff, defaultBody, dates, orphanDates } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Send the set-times alert for one or more festival dates (claim, then send) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        confirmPartial?: boolean;
                        dates: string[];
                        note?: string;
                    };
                };
            };
            responses: {
                /** @description { queued, dates, skipped, recipients } */
                202: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description A date is not a day of the festival with a timed set */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description DRAFT, FESTIVAL_OVER, PARTIAL_RELEASE (error.partial) or ALREADY_RELEASED (error.releases) */
                409: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/{id}/unarchive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Bring an archived festival back to the main list; the auto-archive job skips it from then on */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description { id, archivedAt: null } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/festivals/archived": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List deleted festivals (newest 100) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description [{ id, name, location, deletedAt, publishedAt }] */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Login */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        password: string;
                        username: string;
                    };
                };
            };
            responses: {
                /** @description Login successful */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["AuthEnvelope"];
                    };
                };
                /** @description Invalid credentials */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Account locked */
                423: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Logout */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Session invalidated */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get current user */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Current user info */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["AuthEnvelope"];
                    };
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/oauth/discord/callback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Discord redirect target. Stores a one-time outcome and sends the client its code: web to /login/discord?code=, app to festie://oauth/discord?code=. Writes no identity and no session. */
        get: {
            parameters: {
                query: {
                    code?: string;
                    error?: string;
                    iss?: "https://discord.com";
                    state: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Redirect to the client with a one-time result code. When the state is unknown, expired, replayed or not bound to this browser, it redirects to /login/discord?error=DISCORD_STATE_INVALID instead */
                302: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid query: state absent or malformed, or neither code nor error */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Discord sign-in is not configured */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/oauth/discord/link-ticket": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** App only: a one-time ticket (5 minutes) to start a Discord link or reauth in the system browser. A link needs a recent re-auth. */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        /** @enum {string} */
                        intent: "link" | "reauth";
                    };
                };
            };
            responses: {
                /** @description { ticket } */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not signed in */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Recent re-auth required (REAUTH_REQUIRED) */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/oauth/discord/redeem": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Trade the one-time result code for a sign-in, a signup token, a linked identity or a reauth stamp. The web flow cookie or the app verifier must match the flow that started it. */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        app_verifier?: string;
                        code: string;
                    };
                };
            };
            responses: {
                /** @description signed-in (user, and tokens for the native client), needs-signup (signupToken, suggestedUsername, email, name) or reauth-ok (reauthUntil) */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description linked (identity) */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Code or binding invalid (DISCORD_STATE_INVALID), or Discord was cancelled */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description No session for a link or reauth */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Another session started this flow, or the Discord account is not linked to you */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Email in use, or the Discord account is already linked */
                409: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Discord did not answer */
                502: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/oauth/discord/start": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Start Sign in with Discord (authorization code + PKCE). Web link and reauth need the session cookie; a web link also needs a recent re-auth. App link and reauth need a ticket. */
        get: {
            parameters: {
                query: {
                    app_challenge?: string;
                    intent: "login" | "link" | "reauth";
                    next?: string;
                    platform: "web" | "app";
                    ref?: string;
                    ticket?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Redirect to discord.com/oauth2/authorize */
                302: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid query or ticket */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description No session for a web link or reauth */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Recent re-auth required (REAUTH_REQUIRED) */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Discord sign-in is not configured */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/refresh": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Refresh session token (requires valid session) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description New session token */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/refresh-token": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Exchange refresh token for new session + refresh token */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        refreshToken: string;
                    };
                };
            };
            responses: {
                /** @description Tokens rotated */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["RefreshTokenResponse"];
                    };
                };
                /** @description Invalid/expired refresh token */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/register": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Register new user */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        confirmPassword?: string;
                        dateOfBirth: string;
                        /** Format: email */
                        email: string;
                        password: string;
                        ref?: string;
                        /** @enum {boolean} */
                        tosAccepted: true;
                        username: string;
                    };
                };
            };
            responses: {
                /** @description User created */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["RefreshTokenResponse"];
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/bot/discord-links": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Discord bot only (loopback, X-Festie-Bot-Key). Every active Discord link with its picks-sharing consent. 404 while no valid key hash is configured. */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Links, never an email, username or user id */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            links?: {
                                discordId?: string;
                                sharePicks?: boolean;
                            }[];
                        };
                    };
                };
                /** @description Missing or wrong key */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a loopback request, or proxy headers present */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Bot API is not configured */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/bot/picks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Discord bot only (loopback, X-Festie-Bot-Key). Picks of 2 to 5 Discord ids at one published festival. discordIds is comma separated. Picks come back only when the caller linked Discord and turned on sharing (callerStatus ok); a target who blocked the caller, or any target while the caller is not linked or not sharing, is not_sharing. */
        get: {
            parameters: {
                query: {
                    callerDiscordId: string;
                    discordIds: string;
                    festivalId: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description callerStatus is ok, not_linked or not_sharing. Each user has status ok, not_linked, not_sharing or no_profile, and picks only when status is ok. */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /** @enum {string} */
                            callerStatus?: "ok" | "not_linked" | "not_sharing";
                            festivalId?: string;
                            users?: {
                                discordId?: string;
                                picks?: {
                                    [key: string]: "must" | "want-to-see" | "maybe";
                                };
                                /** @enum {string} */
                                status?: "ok" | "not_linked" | "not_sharing" | "no_profile";
                            }[];
                        };
                    };
                };
                /** @description Invalid query */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Missing or wrong key */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a loopback request, or proxy headers present */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival missing, unpublished or archived, or the Bot API is not configured */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/crews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List user crews */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Crew list */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Crew"][];
                    };
                };
            };
        };
        put?: never;
        /** Create crew */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Crew created */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Crew"];
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/crews/{crewId}/activity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Crew activity feed (cursor-paginated) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Activity entries */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items?: components["schemas"]["CrewActivityEntry"][];
                            nextCursor?: string | null;
                        };
                    };
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/crews/{crewId}/days": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the day answers of current crew members */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Day answers, ordered by user and day */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            days?: {
                                /** @enum {string} */
                                answer: "going" | "maybe" | "no";
                                dayIndex: number;
                                userId: string;
                            }[];
                        };
                    };
                };
                /** @description Not a crew member */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        /** Replace my day answers (a day left out is cleared) */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                };
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        days: {
                            /** @enum {string} */
                            answer: "going" | "maybe" | "no";
                            dayIndex: number;
                        }[];
                    };
                };
            };
            responses: {
                /** @description My day answers */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            days?: {
                                /** @enum {string} */
                                answer: "going" | "maybe" | "no";
                                dayIndex: number;
                                userId: string;
                            }[];
                        };
                    };
                };
                /** @description A day that is not part of this festival */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not a crew member */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/crews/{crewId}/expenses": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List crew expenses */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Expense ledger */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["CrewExpense"][];
                    };
                };
            };
        };
        put?: never;
        /** Add crew expense */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Expense created */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["CrewExpense"];
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/crews/{crewId}/expenses/settlement-plan": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Netted who-pays-whom settlement plan */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Balances + settlements */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["CrewSettlementPlan"];
                    };
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/crews/{crewId}/meeting-points/{mpId}/coming": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Set or clear my I'll be there tap on an active meeting point (idempotent) */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                    mpId: string;
                };
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        coming: boolean;
                    };
                };
            };
            responses: {
                /** @description The meeting point with its coming list */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            meetingPoint?: components["schemas"]["MeetingPoint"];
                        };
                    };
                };
                /** @description Not a crew member */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Meeting point not found or not active */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/crews/{crewId}/overlap": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get crew pick overlap analysis */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Overlap data */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/crews/{crewId}/packing": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List crew packing items */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Packing board */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items?: components["schemas"]["CrewPackingItem"][];
                        };
                    };
                };
            };
        };
        put?: never;
        /** Add packing item */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Item created */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            item?: components["schemas"]["CrewPackingItem"];
                        };
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/crews/{crewId}/polls": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List active crew polls */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Polls (with vote tallies) */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            polls?: components["schemas"]["CrewPoll"][];
                        };
                    };
                };
            };
        };
        put?: never;
        /** Create crew poll */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Poll created */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            poll?: components["schemas"]["CrewPoll"];
                        };
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/crews/{crewId}/rides": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List crew ride offers */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Ride board */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            offers?: components["schemas"]["CrewRideOffer"][];
                        };
                    };
                };
            };
        };
        put?: never;
        /** Add ride offer */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Offer created */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            offer?: components["schemas"]["CrewRideOffer"];
                        };
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/crews/{crewId}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List crew member statuses */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Member statuses */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            statuses?: components["schemas"]["CrewMemberStatus"][];
                        };
                    };
                };
            };
        };
        /** Upsert my own status */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    crewId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Status upserted */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            status?: components["schemas"]["CrewMemberStatus"];
                        };
                    };
                };
            };
        };
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/crews/join": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Join crew by invite code */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        inviteCode: string;
                    };
                };
            };
            responses: {
                /** @description Joined crew (alreadyMember is true on a repeat) */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Crew"];
                    };
                };
                /** @description Invalid code, crew full, or too many crews for this festival */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description CREW_LOCKED: the crew is not taking new members */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Unknown invite code */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invite expired */
                410: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/festivals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List all festivals */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Festival list (ETag-cached) */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["FestivalListItem"][];
                    };
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/festivals/{festivalId}/sets/{setId}/also-picked": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Sets that people who picked this set also picked (anonymous, 20-user floor, max 8) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    festivalId: string;
                    setId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Set ids, best first. Never counts or users. */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            setIds?: string[];
                        };
                    };
                };
                /** @description Set not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/festivals/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get festival by ID */
        get: {
            parameters: {
                query?: {
                    depth?: number;
                };
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Festival data (full depth=2 document; depth=1 returns the FestivalDepth1 shape) */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Festival"];
                    };
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/festivals/{id}/announcements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Active announcements for the banner (sent in the last 24 hours, newest 3) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description FestivalAnnouncement[]; [] for a missing or draft festival */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/festivals/{id}/follow": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Follow a festival (idempotent) */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Following */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            festivalId?: string;
                            following?: boolean;
                        };
                    };
                };
                /** @description Festival not found (missing, deleted or draft) */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        /** Stop following a festival (idempotent) */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Not following */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            festivalId?: string;
                            following?: boolean;
                        };
                    };
                };
            };
        };
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/festivals/follows": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Festivals I follow (published, not deleted), newest first */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Followed festivals */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            festivalIds?: string[];
                        };
                    };
                };
                /** @description Not signed in */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/festivals/past": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List past (archived) festivals, newest first. They stay readable and read-only. */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Archived published festivals (ETag-cached); each item has archivedAt */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["FestivalListItem"][];
                    };
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Health check with metrics */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Health status */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/moderation/blocks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the members you blocked (newest 200) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Blocked members */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            blocks?: {
                                /** Format: date-time */
                                createdAt: string;
                                name: string | null;
                                userId: string;
                                username: string;
                            }[];
                        };
                    };
                };
            };
        };
        put?: never;
        /** Block a member (idempotent, online only) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        userId: string;
                    };
                };
            };
            responses: {
                /** @description Blocked */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            blocked: boolean;
                        };
                    };
                };
                /** @description Blocking yourself */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Member not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/moderation/blocks/{userId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Unblock a member (idempotent, online only) */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    userId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Unblocked */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            blocked: boolean;
                        };
                    };
                };
            };
        };
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/moderation/reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Report a member of a crew you are in (online only) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        crewId: string;
                        /** @default  */
                        details?: string;
                        /** @enum {string} */
                        reason: "harassment" | "inappropriate" | "spam" | "impersonation" | "safety" | "other";
                        reportedUserId: string;
                    };
                };
            };
            responses: {
                /** @description An open report of this member in this crew already exists; its id */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            id: string;
                        };
                    };
                };
                /** @description Report stored */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            id: string;
                        };
                    };
                };
                /** @description Invalid body, or reporting yourself */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description You or the member are not in the crew */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Member not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/moderation/set-reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Report a problem with a festival set: wrong time, wrong stage, cancelled (online only) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        /** @default  */
                        details?: string;
                        festivalId: string;
                        /** @enum {string} */
                        reason: "wrong_time" | "wrong_stage" | "cancelled" | "other";
                        setId: string;
                    };
                };
            };
            responses: {
                /** @description You already have an open report of this set; its id */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            id: string;
                        };
                    };
                };
                /** @description Report stored */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            id: string;
                        };
                    };
                };
                /** @description Invalid body */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Set not found in that festival */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notifications/prefs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get notification preferences */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Preferences */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["NotificationPrefs"];
                    };
                };
            };
        };
        /** Update notification preferences; fields left out keep their value */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        crewMeetingPoints?: boolean;
                        crewMoney?: boolean;
                        crewNudges?: boolean;
                        crewPolls?: boolean;
                        crewReformed?: boolean;
                        crewRides?: boolean;
                        crewUpdates?: boolean;
                        dndEnd?: string | null;
                        dndStart?: string | null;
                        dndTimeZone?: string | null;
                        lineupDrops?: boolean;
                        mustSeeReminderMinutes?: (5 | 10 | 15 | 30 | 60) | null;
                        scheduleChanges?: boolean;
                        setReminders?: boolean;
                        wrapReady?: boolean;
                    };
                };
            };
            responses: {
                /** @description Updated */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["NotificationPrefs"];
                    };
                };
                /** @description Invalid or empty update */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Same as PUT */
        patch: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        crewMeetingPoints?: boolean;
                        crewMoney?: boolean;
                        crewNudges?: boolean;
                        crewPolls?: boolean;
                        crewReformed?: boolean;
                        crewRides?: boolean;
                        crewUpdates?: boolean;
                        dndEnd?: string | null;
                        dndStart?: string | null;
                        dndTimeZone?: string | null;
                        lineupDrops?: boolean;
                        mustSeeReminderMinutes?: (5 | 10 | 15 | 30 | 60) | null;
                        scheduleChanges?: boolean;
                        setReminders?: boolean;
                        wrapReady?: boolean;
                    };
                };
            };
            responses: {
                /** @description Updated */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["NotificationPrefs"];
                    };
                };
                /** @description Invalid or empty update */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        trace?: never;
    };
    "/api/v1/notifications/token": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Register a device push token */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        deviceName?: string | null;
                        linkSession?: boolean;
                        localRemindersCoversUntil?: number | null;
                        localRemindersFestivalId?: string | null;
                        /**
                         * @default web
                         * @enum {string}
                         */
                        platform?: "web" | "ios" | "android";
                        token: string;
                    };
                };
            };
            responses: {
                /** @description Token registered */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid push token */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        /** Unregister a device push token */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        token: string;
                    };
                };
            };
            responses: {
                /** @description Token unregistered */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Token required */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/profiles": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Join a festival (returns the existing profile on a repeat) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        festivalId: string;
                    };
                };
            };
            responses: {
                /** @description My profile */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Profile"];
                    };
                };
                /** @description Invalid festival ID, or too many profiles */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Festival not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/profiles/{festivalId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the caller and their crew mates for a festival (picks of crew mates only; meta.pickCounts holds anonymous per-set counts of all other attendees) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    festivalId: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Profile list */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Profile"][];
                    };
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/profiles/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Update my profile; fields left out keep their value. Send If-Match with the last ETag to detect conflicts */
        put: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        interestAdd?: string[];
                        interestPriority?: {
                            [key: string]: "must" | "want-to-see" | "maybe";
                        };
                        interestRemove?: string[];
                        noteBases?: {
                            [key: string]: string[];
                        };
                        noteDeltas?: {
                            [key: string]: string | null;
                        };
                        notes?: {
                            [key: string]: string;
                        };
                        pickDeltas?: {
                            [key: string]: "must" | "want-to-see" | "maybe" | null;
                        };
                        pickRemove?: string[];
                        picks?: {
                            [key: string]: "must" | "want-to-see" | "maybe";
                        };
                        reminderDeltas?: {
                            [key: string]: (5 | 10 | 15 | 30 | 60) | null;
                        };
                        reminders?: {
                            [key: string]: 5 | 10 | 15 | 30 | 60;
                        };
                    };
                };
            };
            responses: {
                /** @description Profile updated */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Profile"];
                    };
                };
                /** @description Invalid update, or a pick or note for an unknown set */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not your profile */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Profile not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description VERSION_MISMATCH: the profile changed since the If-Match version. NOTE_TOO_LONG: the note also changed on another device, and both texts do not fit in one note */
                409: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Same as PUT */
        patch: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    id: string;
                };
                cookie?: never;
            };
            requestBody?: {
                content: {
                    "application/json": {
                        interestAdd?: string[];
                        interestPriority?: {
                            [key: string]: "must" | "want-to-see" | "maybe";
                        };
                        interestRemove?: string[];
                        noteBases?: {
                            [key: string]: string[];
                        };
                        noteDeltas?: {
                            [key: string]: string | null;
                        };
                        notes?: {
                            [key: string]: string;
                        };
                        pickDeltas?: {
                            [key: string]: "must" | "want-to-see" | "maybe" | null;
                        };
                        pickRemove?: string[];
                        picks?: {
                            [key: string]: "must" | "want-to-see" | "maybe";
                        };
                        reminderDeltas?: {
                            [key: string]: (5 | 10 | 15 | 30 | 60) | null;
                        };
                        reminders?: {
                            [key: string]: 5 | 10 | 15 | 30 | 60;
                        };
                    };
                };
            };
            responses: {
                /** @description Profile updated */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Profile"];
                    };
                };
                /** @description Invalid update, or a pick or note for an unknown set */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not your profile */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Profile not found */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description VERSION_MISMATCH: the profile changed since the If-Match version. NOTE_TOO_LONG: the note also changed on another device, and both texts do not fit in one note */
                409: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        trace?: never;
    };
    "/health/live": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Liveness probe (no DB, no auth) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Alive */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/join/{code}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Crew invite page (HTML with share preview) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    code: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Invite page with crew-specific Open Graph tags */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description CREW_LOCKED: the crew is not taking new members */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description No crew has this code */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The invite code has expired */
                410: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/join/{code}/save.ics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Save a crew invite for later (one all-day calendar event for the festival dates) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    code: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Calendar file */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "text/calendar": string;
                    };
                };
                /** @description Redirect to the invite page when the invite cannot be saved */
                302: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
};
export type webhooks = Record<string, never>;
export type components = {
    schemas: {
        Artist: {
            genres?: string[];
            id?: string;
            links?: {
                [key: string]: string;
            };
            name: string;
            photo?: string;
        };
        AuthEnvelope: {
            organizations?: {
                id: string;
                name: string;
                /** @enum {string} */
                role: "owner" | "editor" | "viewer";
                /** @enum {string} */
                status: "pending" | "active" | "suspended";
                verified: boolean;
            }[];
            organizerPlatform?: boolean;
            pendingEmail?: string | null;
            reactivated?: boolean;
            refreshToken?: string;
            token?: string;
            user: {
                avatarUrl: string | null;
                cashappCashtag: string | null;
                email: string | null;
                emailVerified: boolean;
                id: string;
                name: string | null;
                paypalHandle: string | null;
                publicSchedule: boolean;
                username: string;
                venmoHandle: string | null;
            };
        };
        Crew: {
            createdAt: string;
            createdBy: string;
            festivalId: string;
            homeBaseLocation: string | null;
            homeBasePlanB: string | null;
            homeBaseTime: string | null;
            homeBaseUpdatedAt: string | null;
            id: string;
            inviteCode?: string;
            inviteExpiresAt?: string | null;
            inviteLocked: boolean;
            joinedAt?: string;
            maxMembers?: number;
            memberCount: number;
            members: {
                avatarKey: string | null;
                avatarVersion: string | null;
                joinedAt?: string;
                name: string;
                /** @enum {string} */
                role: "owner" | "member";
                userId: string;
                username: string;
            }[];
            name: string;
            owner: string;
            photoAlbumUrl: string | null;
            reformedFrom: string | null;
            /** @enum {string} */
            role?: "owner" | "member";
            totem_emoji: string | null;
            totem_name: string | null;
            updatedAt: string;
        };
        CrewActivityEntry: {
            created_at: string;
            crew_id: string;
            detail: string | null;
            id: string;
            type: string;
            user_id: string;
            username: string;
        };
        CrewExpense: {
            amount: string;
            category: string;
            confirmed_at?: string | null;
            created_at: string;
            created_by?: string | null;
            crew_id: string;
            description: string;
            disputed_at?: string | null;
            id: string;
            paid_by: string;
            paid_by_name?: string;
            planned: boolean;
            split_amounts?: {
                [key: string]: number;
            } | null;
            split_with: string[];
            updated_at?: string | null;
            updated_by?: string | null;
        };
        CrewMember: {
            avatarKey: string | null;
            avatarVersion: string | null;
            joinedAt?: string;
            name: string;
            /** @enum {string} */
            role: "owner" | "member";
            userId: string;
            username: string;
        };
        CrewMemberStatus: {
            avatar_key?: string | null;
            avatar_version?: string | null;
            crew_id: string;
            eta_minutes: number | null;
            latitude: number | null;
            location_captured_at: string | null;
            longitude: number | null;
            name?: string | null;
            note: string | null;
            status: string | null;
            target_meeting_point_id: string | null;
            updated_at: string;
            user_id: string;
            username?: string;
        };
        CrewPackingItem: {
            brought_by: string | null;
            claimed: boolean;
            created_at: string;
            created_by: string;
            creator_name?: string;
            crew_id: string;
            id: string;
            label: string;
        };
        CrewPoll: {
            closed: boolean;
            closed_at?: string | null;
            closes_at: string | null;
            created_at: string;
            created_by: string;
            crew_id: string;
            id: string;
            multi_answer?: boolean;
            nudged_at?: string | null;
            options: string[];
            question: string;
            vote_count?: string;
            votes?: {
                option: number | null;
                user_id: string | null;
            }[];
        };
        CrewPollVote: {
            option: number | null;
            user_id: string | null;
        };
        CrewRideOffer: {
            created_at: string;
            created_by: string;
            creator_name?: string;
            crew_id: string;
            depart_at: string | null;
            depart_from: string | null;
            driver: string | null;
            id: string;
            note: string | null;
            seats: number | null;
        };
        CrewSettlementPlan: {
            balances: {
                balance: number;
                userId: string;
                username: string;
            }[];
            currency?: string;
            left?: {
                balance: number;
                userId: string;
                username: string;
            }[];
            settlements: {
                amount: number;
                amountCents: number;
                fromName: string;
                fromUserId: string;
                payeeHandles: {
                    cashapp: string | null;
                    paypal: string | null;
                    venmo: string | null;
                };
                toName: string;
                toUserId: string;
            }[];
        };
        Day: {
            date?: string;
            id?: string;
            name?: string;
            sets?: components["schemas"]["Set"][];
        };
        Error: {
            data?: null;
            error?: {
                /** @description Machine-readable error code */
                code?: string;
                /** @description Per-field validation failures, present on input validation errors */
                fields?: {
                    message?: string;
                    /** @description Dotted path of the invalid field */
                    path?: string;
                }[];
                message?: string;
                /** @description Whether the client should retry this request */
                retryable?: boolean;
                status?: number;
            };
        };
        Festival: {
            archivedAt?: string | null;
            b2bSeparator: string;
            createdAt: string;
            days: {
                date: string;
                dayIndex: number;
                label: string;
                sets: {
                    artist: string | null;
                    artists: {
                        genres?: string[];
                        id?: string;
                        links?: {
                            [key: string]: string;
                        };
                        name: string;
                        photo?: string;
                    }[];
                    endTime: string | null;
                    id: string;
                    linkUrl: string | null;
                    movedAt?: string;
                    movedFrom?: {
                        dayIndex: number;
                        end: string | null;
                        stageId: string | null;
                        start: string | null;
                    };
                    stageId: string | null;
                    startTime: string | null;
                }[];
            }[];
            id: string;
            latitude?: number | null;
            lineup: {
                announcedAt: string;
                artists: {
                    genres?: string[];
                    id?: string;
                    links?: {
                        [key: string]: string;
                    };
                    name: string;
                    photo?: string;
                }[];
                dayDate: string | null;
                displayName: string | null;
                id: string;
                linkedSetIds: string[];
                /** @enum {string} */
                status: "announced" | "cancelled";
                tier: number | null;
            }[];
            location: string;
            longitude?: number | null;
            mapConfig: {
                amenities?: {
                    features: {
                        geometry: {
                            coordinates: (number)[];
                            /** @enum {string} */
                            type: "Point";
                        };
                        properties: {
                            /** @enum {string} */
                            amenityType: "water" | "medical" | "toilet" | "food" | "atm" | "entrance" | "exit" | "info" | "charging";
                            id: string;
                            label: string;
                        };
                        /** @enum {string} */
                        type: "Feature";
                    }[];
                    /** @enum {string} */
                    type: "FeatureCollection";
                };
                bounds?: ((number)[] | (number)[])[];
                center?: (number)[];
                offlineBasemap?: {
                    attribution?: string;
                    pmtilesUrl: string;
                };
                siteplan?: {
                    corners: ((number)[] | (number)[] | (number)[] | (number)[])[];
                    /** Format: starts_with */
                    imageUrl: string;
                    opacity: number;
                };
                /** @enum {number} */
                version: 1;
                zones?: {
                    features: {
                        geometry: {
                            coordinates: (number)[][][];
                            /** @enum {string} */
                            type: "Polygon";
                        };
                        properties?: {
                            [key: string]: unknown;
                        };
                        /** @enum {string} */
                        type: "Feature";
                    }[];
                    /** @enum {string} */
                    type: "FeatureCollection";
                };
            } | null;
            name: string;
            seriesId?: string | null;
            slug?: string | null;
            stages: {
                color: string | null;
                id: string;
                latitude: number | null;
                longitude: number | null;
                name: string;
            }[];
            timeZone: string | null;
            updatedAt: string;
        };
        FestivalDepth1: {
            createdAt: string;
            days: {
                date: string;
                label: string;
                sets: {
                    artist: string | null;
                    artists: {
                        genres?: string[];
                        id?: string;
                        links?: {
                            [key: string]: string;
                        };
                        name: string;
                        photo?: string;
                    }[];
                    endTime: string | null;
                    id: string;
                    movedAt?: string;
                    movedFrom?: {
                        dayIndex: number;
                        end: string | null;
                        stageId: string | null;
                        start: string | null;
                    };
                    stageId: string | null;
                    startTime: string | null;
                }[];
            }[];
            id: string;
            latitude?: number | null;
            lineup: {
                announcedAt: string;
                artists: {
                    genres?: string[];
                    id?: string;
                    links?: {
                        [key: string]: string;
                    };
                    name: string;
                    photo?: string;
                }[];
                dayDate: string | null;
                displayName: string | null;
                id: string;
                linkedSetIds: string[];
                /** @enum {string} */
                status: "announced" | "cancelled";
                tier: number | null;
            }[];
            location: string;
            longitude?: number | null;
            mapConfig: {
                amenities?: {
                    features: {
                        geometry: {
                            coordinates: (number)[];
                            /** @enum {string} */
                            type: "Point";
                        };
                        properties: {
                            /** @enum {string} */
                            amenityType: "water" | "medical" | "toilet" | "food" | "atm" | "entrance" | "exit" | "info" | "charging";
                            id: string;
                            label: string;
                        };
                        /** @enum {string} */
                        type: "Feature";
                    }[];
                    /** @enum {string} */
                    type: "FeatureCollection";
                };
                bounds?: ((number)[] | (number)[])[];
                center?: (number)[];
                offlineBasemap?: {
                    attribution?: string;
                    pmtilesUrl: string;
                };
                siteplan?: {
                    corners: ((number)[] | (number)[] | (number)[] | (number)[])[];
                    /** Format: starts_with */
                    imageUrl: string;
                    opacity: number;
                };
                /** @enum {number} */
                version: 1;
                zones?: {
                    features: {
                        geometry: {
                            coordinates: (number)[][][];
                            /** @enum {string} */
                            type: "Polygon";
                        };
                        properties?: {
                            [key: string]: unknown;
                        };
                        /** @enum {string} */
                        type: "Feature";
                    }[];
                    /** @enum {string} */
                    type: "FeatureCollection";
                };
            } | null;
            name: string;
            slug?: string | null;
            stages: {
                color: string | null;
                id: string;
                latitude: number | null;
                longitude: number | null;
                name: string;
            }[];
            updatedAt: string;
        };
        FestivalListItem: {
            dayCount: number;
            endDate: string | null;
            id: string;
            lineupCount: number;
            location: string;
            name: string;
            /** @enum {string|null} */
            scheduleProgress?: "times" | "days" | "lineup" | null;
            seriesId?: string | null;
            slug?: string | null;
            stageCount: number;
            startDate: string | null;
            timeZone?: string | null;
        };
        FestivalSet: {
            artist: string | null;
            artists: {
                genres?: string[];
                id?: string;
                links?: {
                    [key: string]: string;
                };
                name: string;
                photo?: string;
            }[];
            endTime: string | null;
            id: string;
            linkUrl: string | null;
            movedAt?: string;
            movedFrom?: {
                dayIndex: number;
                end: string | null;
                stageId: string | null;
                start: string | null;
            };
            stageId: string | null;
            startTime: string | null;
        };
        MeetingPoint: {
            active: boolean;
            coming?: string[];
            created_at: string;
            created_by: string;
            creator_name?: string;
            crew_id: string;
            edit_was?: {
                location?: string;
                meetAt?: string | null;
            } | null;
            edited_at?: string | null;
            edited_by?: string | null;
            editor_name?: string | null;
            expires_at: string | null;
            id: string;
            label: string;
            latitude: number | null;
            location: string;
            longitude: number | null;
            meet_at: string | null;
            recurs_daily: boolean;
            stage_reference: string | null;
            type: string;
            updated_at: string;
        };
        NotificationPrefs: {
            crewMeetingPoints: number;
            crewMoney: number;
            crewNudges: number;
            crewPolls: number;
            crewReformed: number;
            crewRides: number;
            crewUpdates: number;
            dndEnd: string | null;
            dndStart: string | null;
            dndTimeZone: string | null;
            lineupDrops: number;
            mustSeeReminderMinutes: number | null;
            scheduleChanges: number;
            setReminders: number;
            userId: string;
            wrapReady: number;
        };
        /** @enum {string} */
        PickPriority: "must" | "want-to-see" | "maybe";
        Profile: {
            avatarUrl: string | null;
            createdAt: string;
            festivalId: string;
            id: string;
            interests?: {
                [key: string]: {
                    at?: string;
                    /** @enum {string} */
                    priority?: "must" | "want-to-see" | "maybe";
                    sets?: string[];
                    /** @enum {string} */
                    state: "open" | "converted";
                };
            };
            name: string;
            notes?: {
                [key: string]: string;
            };
            picks: {
                [key: string]: "must" | "want-to-see" | "maybe";
            };
            reminders?: {
                [key: string]: number;
            };
            updatedAt: string;
            userId: string | null;
        };
        RefreshTokenResponse: {
            organizations?: {
                id: string;
                name: string;
                /** @enum {string} */
                role: "owner" | "editor" | "viewer";
                /** @enum {string} */
                status: "pending" | "active" | "suspended";
                verified: boolean;
            }[];
            organizerPlatform?: boolean;
            pendingEmail?: string | null;
            reactivated?: boolean;
            refreshToken?: string;
            token?: string;
            user: {
                avatarUrl: string | null;
                cashappCashtag: string | null;
                email: string | null;
                emailVerified: boolean;
                id: string;
                name: string | null;
                paypalHandle: string | null;
                publicSchedule: boolean;
                username: string;
                venmoHandle: string | null;
            };
        };
        Set: {
            endTime?: string | null;
            id?: string;
            linkUrl?: string | null;
            name?: string;
            stageId?: string;
            startTime?: string | null;
        };
        Stage: {
            color: string | null;
            id: string;
            latitude: number | null;
            longitude: number | null;
            name: string;
        };
        Success: {
            /** @description Response payload */
            data?: unknown;
            error?: null;
            /** @description Optional metadata (pagination, etc.) */
            meta?: Record<string, never>;
        };
        User: {
            avatarUrl: string | null;
            cashappCashtag: string | null;
            email: string | null;
            emailVerified: boolean;
            id: string;
            name: string | null;
            paypalHandle: string | null;
            publicSchedule: boolean;
            username: string;
            venmoHandle: string | null;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
};
export type $defs = Record<string, never>;
export type operations = Record<string, never>;
