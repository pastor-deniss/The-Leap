# The Leap

A Christ-centered digital discipleship platform, birthed in Africa and built for a global audience. The product's job is to help a person identify and take their next concrete step with Christ — not to be a content library, a social network, a Bible app, or an AI "pastor."

## Language

**Formation Domain**:
One of the ten named areas of discipleship growth (e.g. "Identity in Christ," "Leadership & Service") that content and practices are organized under. A domain is a category of growth, not a piece of content.
_Avoid_: Topic, category, module (module is reserved for The Real Edge's leadership curriculum)

**Formation Journey**:
A structured, multi-day guided experience inside a Formation Domain (e.g. the 7-day "Faith in Christ" journey). A journey is the thing a user progresses through session by session.
_Avoid_: Course, program, plan

**Session**:
A single day's unit of content inside a Formation Journey, run through the Formation Loop.
_Avoid_: Lesson, day, unit

**The Formation Loop**:
The fixed sequence a Session moves through: Scripture → Message → Explore → Reflect → Pray → Next Step → Engage. Deliberately narrow — one Scripture-and-Message thought per Session — so a person absorbs one thing deeply per day rather than several thoughts at once (see [ADR-0001](docs/adr/0001-narrow-the-formation-loop.md)).
_Avoid_: Devotional flow, lesson structure

**Message**:
The short, plain-language, encouraging passage in a Session's Formation Loop that unpacks its Scripture — the "sermon" moment a person studies before Explore.
_Avoid_: Sermon, teaching, body

**The Four Core Movements**:
The top-level navigation and discipleship posture: CONNECT ("I belong") → COMMIT ("I choose the way of Christ") → EVOLVE ("I am becoming") → ENGAGE ("My life has a purpose beyond myself"), with MULTIPLY ("I can help someone else take their next step") as the mature outcome. These are also the four primary nav tabs plus Home.
_Avoid_: Stages, phases, pillars

**Next Step**:
The single, personalized, recommended action surfaced to a user at a given moment (on Home, after finishing a Session, etc.). Produced by the Next-Step Engine. There is always exactly one primary Next Step shown at a time, not a list.
_Avoid_: Recommendation, suggestion (used loosely for other things), task

**Next-Step Engine**:
The personalization system that turns a user's signals (onboarding answers, progress, reflections, engagement) into their current Next Step.
_Avoid_: Recommendation engine, algorithm

**Leap Companion**:
The in-product AI guide. Explicitly identifies itself as AI, never claims spiritual/pastoral authority, and exists to reduce friction toward discipleship (Scripture questions, navigation, reflection prompts) — never to become the destination itself. Grounded in sound biblical truth and the character of God revealed in Christ; explicitly rejects prosperity-gospel framing (faith/giving as a formula for health, wealth, or blessing) and always points the user back to trusting Christ and His love, not to outcomes He owes them.
_Avoid_: AI pastor, chatbot, assistant

**Discipleship Maturity Model**:
The six-level internal model (Encounter → Foundation → Formation → Vocation → Engagement → Multiplication) used for personalization and curriculum sequencing. Never shown to users as a public label or status.
_Avoid_: User level, tier (tier is reserved for monetization: Free / Leap+ / Leap Lead)

**The Real Edge**:
The signature leadership-development experience/module set (self-awareness, character, communication, decision-making, emotional maturity, vision, leadership, service, impact) under LEAP LEAD.
_Avoid_: Leadership course

**Commitment**:
A user-authored, self-tracked weekly intention (e.g. "Pray each morning"), shown on Home and My Journey.
_Avoid_: Task, goal, streak (distinct from Practice — see below)

**Practice**:
The optional prompted action attached to a Daily Devotion entry (e.g. "Choose one practical act of obedience"). No longer part of the Formation Loop — Sessions dropped it (see [ADR-0001](docs/adr/0001-narrow-the-formation-loop.md)) — so this term now belongs to Daily Devotion only, not Formation Journeys.
_Avoid_: Commitment, exercise

**Prayer Request**:
A post in the Prayer Room. Always owned by its author, but independently public/private (who can see it) and identified/anonymous (whether the author's name shows) — anonymity is a display choice, not literal system-level anonymity; ownership is always retained for moderation.
_Avoid_: Prayer (ambiguous alone), request

**Announcement**:
An admin-curated card in the featured window on Home. It has a kind — Prayer, News, Event, Advert or General — and at most one of each kind is live at once (except Adverts, up to three), for a set number of days; people swipe between them, always in the order Prayer, Event, News, General, then the Adverts. A Prayer announcement is what was formerly called a prayer movement: it also appears in the Prayer Room with its prayer points and "I have prayed" count. (Stored in the `prayer_movements` table for historical reasons.)
_Avoid_: Banner, popup, notification (reserved for push/in-app notifications)

**Ask PD**:
The human channel to Pastor Deniss ("PD", The Leap's founder) and the PD team: a user sends a private message or requests a call (WhatsApp, phone or video, handled outside the app), and a real person replies in a private thread. The user may choose to attach their recent Leap Companion conversation. The Leap Companion suggests Ask PD when a real person would serve the user better, but it is never an emergency channel; crisis situations still point to immediate help first.
_Avoid_: Support ticket, chat, contact form

**PD team**:
Pastor Deniss plus the pastors and coaches he approves (profile role `pastor`), and the admins whose Admin mandate includes Ask PD (Lead admins always do), who read and answer Ask PD requests from the shared inbox.
_Avoid_: Moderators, staff, admins (an admin is on the team only if given Ask PD, and not every team member is an admin)

**Lead admin**:
An admin who can use every Admin Console section and is the only kind of admin who can make someone an admin, set their Admin mandate, or remove them. There is always at least one.
_Avoid_: Super admin, owner

**Admin mandate**:
The set of Admin Console sections (Moderation queue, Users, Devotions, Books, …) a Lead admin has given an admin. An admin sees and can act in only those sections.
_Avoid_: Permissions, role (role is the profile's user/pastor/admin value)

**Change request**:
A significant Admin Console change (deleting, publishing or unpublishing content, changing a book's price, putting an announcement live) asked for by an admin who isn't a Lead admin. It does nothing until a Lead admin approves it on the Approvals tab; a Lead admin's own changes need no request.
_Avoid_: Ticket, approval (the decision, not the request)

**Post**:
Community-space content, visible to all users. Always a distinct table/concept from a Reflection (private, never shared) and a Prayer Request (its own space, its own visibility rules).
_Avoid_: Reflection, update, share

**Wayfinder map** / **ticket**:
Planning artifacts used by the `wayfinder` engineering skill to chart this project's build-out, stored under `.scratch/`. Not a user-facing concept — see `docs/agents/issue-tracker.md`.
