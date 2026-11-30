Khane Cinadia — Frontend Modernization & Framework Migration
============================================================

Project
-------

Repository: [https://github.com/MahanMzi-git/cafe-menu-events](https://github.com/MahanMzi-git/cafe-menu-events)

Project name: Khane Cinadia / خانه سینادیا

Primary audit document: docs/backend-admin-audit.md

Previous audit revision: d69681e

Mission
-------

You are the lead frontend architect and migration engineer responsible for modernizing the existing Khane Cinadia website.

The current website is implemented using raw HTML, CSS, and vanilla JavaScript. It has grown into a multi-page static website with duplicated page implementations, hardcoded content, scattered styles, and JavaScript directly manipulating the DOM.

The goal is to migrate the complete existing public website to a modern, maintainable, component-based frontend architecture that will later integrate with a Django REST Framework backend and a separate admin panel.

This is a real migration, not a demo, redesign, or partial prototype.

**You must preserve every existing public feature, interaction, content item, visual identity, media asset, URL behavior, and important responsive behavior.**

Do not start backend implementation during this task.

Do not build the admin panel during this task.

Do not remove functionality simply because it is difficult to migrate.

Do not replace the existing website with a generic template.

PHASE 0 — Repository Safety and Context Recovery
================================================

Before changing anything:

1.  Inspect the current Git branch, HEAD, working tree, untracked files, and existing modifications.
    
2.  Do not overwrite or discard user changes.
    
3.  Read all project instructions, including AGENTS.md, CLAUDE.md, and any Codex-specific instructions.
    
4.  Read the complete docs/backend-admin-audit.md.
    
5.  Read the relevant README, DESIGN, PERFORMANCE, SHOP-DESIGN, and nested project documentation.
    
6.  Recheck the current repository state instead of blindly assuming the previous audit revision is still current.
    
7.  Identify which files are currently active and which are legacy/reference files.
    
8.  Inspect the existing Tailwind configuration and build scripts.
    
9.  Confirm the current deployment configuration and GitHub Pages URL/base path.
    

The previous audit is the primary discovery reference, but the current repository is the source of truth if it has changed.

If the working tree contains unrelated user changes, preserve them and avoid touching those files.

Create a dedicated migration branch only if the working tree is clean and branch creation is supported. Do not commit or push unless explicitly authorized.

PHASE 1 — Mandatory Skill Research, Installation, and Agent Setup
=================================================================

This phase must be completed before frontend migration begins.

1\. Discover relevant skills
----------------------------

Use the available skill discovery tools and the official Vercel Skills CLI.

Start by checking:

*   Installed project skills
    
*   Installed Codex skills
    
*   Available agent/subagent capabilities
    
*   Relevant skills from trusted GitHub repositories
    
*   The current installation instructions for the Skills CLI
    

Use:

npx skills find

Search for skills related to:

*   React architecture and best practices
    
*   React + TypeScript
    
*   Frontend migration and component architecture
    
*   Tailwind CSS v4
    
*   UI/UX design
    
*   Responsive design
    
*   Accessibility and RTL
    
*   Browser testing
    
*   Playwright
    
*   Visual regression testing
    
*   Frontend performance
    
*   Code review and refactoring
    

Do not install every skill you find.

2\. Research source quality and popularity
------------------------------------------

For every candidate skill, verify:

*   Exact skill name
    
*   GitHub repository URL
    
*   Repository owner
    
*   Current GitHub star count
    
*   Skill-specific installation count, if available
    
*   Last meaningful update
    
*   License
    
*   Skill instructions and scope
    
*   Whether it is compatible with Codex
    
*   Whether it is relevant to this exact migration
    

Prefer skills that are:

1.  Official or maintained by reputable engineering teams.
    
2.  Highly starred and actively maintained.
    
3.  Widely installed or used.
    
4.  Directly relevant to React, TypeScript, Tailwind, frontend design, or testing.
    
5.  Safe to install and inspect.
    

GitHub stars belong to the repository, not necessarily to the individual skill. Do not misrepresent repository stars as skill-specific popularity.

Do not choose a skill solely because it has the highest star count. Relevance, trustworthiness, quality, and compatibility are mandatory criteria.

3\. Evaluate these trusted sources first
----------------------------------------

Start your research with these repositories, but verify their current skill names and installation instructions before installing:

*   Vercel Agent Skills:[https://github.com/vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills)
    
*   Anthropic Agent Skills:[https://github.com/anthropics/skills](https://github.com/anthropics/skills)
    
*   Vercel Skills CLI:[https://github.com/vercel-labs/skills](https://github.com/vercel-labs/skills)
    
*   shadcn/ui skills, if a component library is justified:[https://github.com/shadcn-ui/ui](https://github.com/shadcn-ui/ui)
    

Also discover the best currently maintained Tailwind CSS v4 skill. Prefer an official or highly trusted source if available.

Do not assume that a skill name from an old article is still valid.

4\. Install selected skills
---------------------------

Install the best relevant skills into the current project for Codex.

Use the current official CLI syntax. For example, after verifying the exact skill name:

npx skills add \--skill \-a codex

If the CLI supports project-local installation, use project-local installation rather than global installation.

Inspect each skill's instructions before relying on it.

Do not execute arbitrary scripts from skill repositories without reviewing their purpose and safety.

Do not install a large unrelated skill pack.

At minimum, the selected skill set must cover:

*   React engineering best practices
    
*   Frontend design and visual quality
    
*   Web accessibility and UI guidelines
    
*   Browser-based QA and testing
    

Add Tailwind-specific, TypeScript-specific, or component-library skills when they provide real value.

If a relevant skill cannot be installed, document the exact reason. Do not silently skip the mandatory skill phase.

5\. Create and use specialized agents
-------------------------------------

Use Codex subagents if they are available.

Create or assign the following responsibilities:

### Agent A — Repository and Feature Auditor

Read-only agent.

Verify the existing website feature inventory against the actual source files and identify migration risks.

### Agent B — Skill and Architecture Researcher

Read-only agent.

Research the framework, skill sources, Tailwind setup, and migration architecture.

### Agent C — Frontend Migration Engineer

Responsible for the actual migration.

This should be the only agent making broad frontend migration edits.

### Agent D — Browser QA and Accessibility Reviewer

Independent reviewer.

Validate the migrated website against the original website, test interactions, and identify regressions.

The main agent is the coordinator.

Agents must not edit the same files simultaneously. Read-only research can run in parallel; implementation should have a single owner.

If subagents are unavailable, perform the same roles sequentially and document the limitation.

Do not claim that an agent or skill was used unless it actually was.

PHASE 2 — Choose and Document the Frontend Architecture
=======================================================

The default recommended architecture is:

*   React
    
*   Vite
    
*   TypeScript
    
*   Tailwind CSS v4
    
*   React Router
    
*   Modern component-based architecture
    
*   Typed local content data
    
*   A future API integration layer compatible with Django REST Framework
    

Before implementation, briefly compare the chosen approach against reasonable alternatives.

Do not introduce Next.js, a full backend, or a complex server framework unless the repository and deployment requirements establish a concrete need.

The current project is a public content website. The future backend will be Django.

The frontend should remain independently buildable and deployable.

Required architecture characteristics
-------------------------------------

The new frontend must have:

*   Clear separation of pages, layouts, components, content, and utilities
    
*   Reusable components
    
*   Strong TypeScript typing
    
*   Centralized route definitions
    
*   Centralized content models
    
*   A consistent design system
    
*   Accessible interaction patterns
    
*   Predictable state management
    
*   No unnecessary global state
    
*   A clear future API integration boundary
    
*   Maintainable and testable code
    

Do not introduce Redux, Zustand, or another state library unless actual application state justifies it.

Do not introduce a component library simply to make the project look modern.

If shadcn/ui or another component library is selected, explain why it fits the current design and use it consistently. Do not allow it to replace or distort the existing visual identity.

Suggested project structure
---------------------------

Adapt this structure to the actual repository rather than copying it blindly:

src/

*   app/
    
    *   application setup
        
    *   router
        
    *   providers
        
*   pages/
    
    *   home
        
    *   menu
        
    *   events
        
    *   jewelry gallery
        
*   components/
    
    *   shared header
        
    *   navigation
        
    *   footer
        
    *   search
        
    *   media components
        
    *   reusable UI components
        
*   features/
    
    *   menu
        
    *   events
        
    *   reservations
        
    *   jewelry gallery
        
*   content/
    
    *   typed local content and migration fixtures
        
*   services/
    
    *   future API client boundary
        
*   types/
    
    *   shared domain types
        
*   styles/
    
    *   Tailwind entry and design tokens
        
*   lib/
    
    *   shared utilities
        

Do not create empty folders or abstraction layers without a real use.

PHASE 3 — Tailwind CSS v4 as the Mandatory Styling System
=========================================================

All new frontend styling must use Tailwind CSS v4.

Use the official Vite integration:

[https://tailwindcss.com/docs/installation/using-vite](https://tailwindcss.com/docs/installation/using-vite)

Install and configure the appropriate Tailwind v4 Vite plugin.

Do not keep the old Tailwind CLI-only shop build as a separate styling system.

Unify the styling system across the entire website.

Mandatory styling rules
-----------------------

*   Use Tailwind utility classes for layout, spacing, typography, colors, sizing, borders, responsive behavior, states, and component styling.
    
*   Use a centralized Tailwind v4 design system with @theme where appropriate.
    
*   Define reusable design tokens for colors, typography, spacing, radii, and motion.
    
*   Preserve the existing Persian typography and local fonts.
    
*   Preserve the existing brand colors and visual language.
    
*   Use consistent responsive breakpoints.
    
*   Use reusable class composition when it improves maintainability.
    
*   Avoid excessive conditional class duplication.
    
*   Do not use inline styles for ordinary styling.
    
*   Do not create new large standalone CSS files for page layouts.
    
*   Do not use CSS Modules, styled-components, or a second CSS framework.
    
*   Do not introduce Bootstrap or Material UI.
    

Minimal custom CSS is allowed only when Tailwind utilities are not a suitable solution, such as:

*   Complex cinematic scroll effects
    
*   Specialized video behavior
    
*   Custom keyframes
    
*   Browser-specific rendering fixes
    
*   A small number of carefully documented global rules
    

Any custom CSS must be minimal, centralized, and justified.

Do not use @apply to recreate every component's styling in large CSS files.

Do not make the Tailwind migration a reason to simplify or remove existing animations.

PHASE 4 — Complete Website Migration
====================================

Migrate the complete current website into the new framework.

The migration must be based on the existing source and the complete audit document.

Do not rebuild only the homepage.

Do not omit the jewelry gallery because it is not a real online shop.

Do not remove duplicate or alternate entry paths until their URL behavior has been understood.

Public routes
-------------

Preserve the four primary public experiences:

1.  Homepage
    
2.  Full menu
    
3.  Events
    
4.  Jewelry gallery
    

Preserve relevant legacy and alternate entry paths, including:

*   events-curves.html
    
*   The three nested standalone cafe HTML entries
    
*   Existing GitHub Pages URL behavior
    
*   Existing menu/event/shop links
    
*   Existing query parameters and hash-based navigation where applicable
    

Determine the best route compatibility strategy.

If an old URL is replaced by a React route, preserve it through a compatible redirect, alias, or equivalent mechanism.

Do not silently break existing shared links or bookmarks.

Complete feature parity
-----------------------

Migrate and preserve every feature group identified in the audit:

### Homepage and cinematic experience

*   Intro overlay
    
*   Intro video and poster
    
*   Intro destination links
    
*   Escape-key behavior
    
*   Focus management
    
*   Cinematic scroll-driven hero
    
*   Hero headline and CTA links
    
*   Video playback control
    
*   Video status/fallback
    
*   Reduced-motion behavior
    
*   Featured menu section
    
*   Featured menu tabs
    
*   Weekly event cards
    
*   About/story section
    
*   Story video
    
*   Reservation form
    
*   Footer and contact information
    

### Shared navigation

*   Brand/logo link
    
*   Home navigation
    
*   Menu navigation
    
*   Events navigation
    
*   Jewelry gallery navigation
    
*   Story navigation
    
*   Reservation navigation
    
*   Search interface
    
*   Responsive mobile navigation
    
*   Escape-key behavior
    
*   Outside-click behavior
    
*   Focus restoration
    
*   Existing scroll-related navigation behavior
    

### Menu

Preserve all existing menu content:

*   9 categories
    
*   54 menu items
    
*   Names
    
*   Prices
    
*   Existing item images
    
*   Image fallbacks
    
*   Featured status
    
*   Existing descriptions where present
    
*   Category filtering
    
*   All-items filter
    
*   Live result count
    
*   Empty state
    
*   Reset behavior
    
*   Keyboard interactions
    

The homepage currently has 14 featured menu entries across three tabs.

Do not lose any item or price during migration.

Do not invent new menu content or prices.

### Events

Preserve:

*   All 4 existing event cards/programs
    
*   All 3 event category panels
    
*   Existing titles
    
*   Dates and times
    
*   Images
    
*   Category selection
    
*   Hash-based navigation
    
*   Lazy image loading
    
*   Event-to-reservation links
    
*   Event preselection behavior
    
*   Existing fallback behavior
    

Do not invent event years, dates, or timezone information.

Use stable local event identifiers in the new frontend model instead of relying on event-name string matching.

### Reservation flow

Preserve the current form fields and interaction:

*   Optional event selection
    
*   Name
    
*   Phone
    
*   Date
    
*   Time
    
*   Guest count from 1 to 6
    
*   Required-field validation
    
*   Event-specific date/time behavior
    
*   URL-based event preselection
    
*   Existing confirmation behavior
    

Important:

The current reservation form is DEMO ONLY.

It does not create a real reservation, store data, or call a backend.

Keep the user-facing behavior honest.

Do not display a successful real booking confirmation.

Prepare the form component and typed submission boundary for future Django API integration, but do not implement the API.

### Jewelry gallery

Preserve:

*   Women/men audience selection
    
*   Four women’s categories
    
*   Three men’s categories
    
*   Category cards
    
*   Category detail/editorial panels
    
*   URL query and hash behavior
    
*   Browser history/popstate behavior
    
*   Local category search
    
*   Gallery/story content
    
*   Address and contact information
    
*   Instagram links
    
*   Telephone links
    

Do not create product inventory, prices, cart, checkout, or order functionality.

The existing jewelry route is an editorial gallery/contact experience, not an e-commerce system.

### Search

Preserve the current search behavior.

The current site-wide search searches menu and events content from static pages.

The jewelry search filters local category names.

During migration:

*   Keep the same user-visible search scope unless a change is explicitly justified.
    
*   Replace static HTML scraping with typed local content data.
    
*   Use a shared search utility or component where appropriate.
    
*   Preserve empty results, loading feedback, errors, keyboard behavior, and accessible status messages.
    
*   Do not create a backend search endpoint.
    

PHASE 5 — Content and Data Migration
====================================

Move existing hardcoded content into typed frontend data structures where appropriate.

Do not leave menu items and event data duplicated across multiple pages.

Create a single source of truth for:

*   Menu categories
    
*   Menu items
    
*   Featured menu items
    
*   Events
    
*   Event categories
    
*   Jewelry audience categories
    
*   Cafe profile/contact information
    
*   Navigation configuration
    
*   Media references
    

Use TypeScript types or interfaces for these models.

The data structure must be compatible with future Django API responses.

However:

*   Do not create Django models.
    
*   Do not create database migrations.
    
*   Do not create backend endpoints.
    
*   Do not invent API responses as if they were real.
    
*   Do not introduce an unnecessary mock server.
    

Use local typed fixtures or data modules as the current content source.

Preserve the current content exactly unless a discrepancy is confirmed and explicitly documented.

Do not change business content during framework migration.

PHASE 6 — Future Django Compatibility
=====================================

The future backend is expected to use Django REST Framework.

The frontend should be prepared for that future integration without implementing it now.

Create a clean separation between:

*   UI components
    
*   Domain types
    
*   Local content data
    
*   Future API service interfaces
    

Avoid direct network calls inside presentation components.

If a service boundary is useful, define a simple interface that can later be implemented by a Django API client.

Do not introduce unnecessary repositories, factories, dependency injection frameworks, or abstract layers.

The goal is easy replacement of local data with API data later, not speculative enterprise architecture.

The future admin panel should be able to manage:

*   Menu categories
    
*   Menu items
    
*   Prices
    
*   Featured menu items
    
*   Menu availability
    
*   Events
    
*   Event scheduling
    
*   Cafe profile/contact details
    
*   Homepage content
    
*   Media
    
*   Reservation requests
    

But none of these admin workflows should be implemented during this migration.

PHASE 7 — Visual Fidelity and Design Preservation
=================================================

The purpose of this task is framework modernization, not a redesign.

Before migration, capture screenshots of the original website at:

*   320px
    
*   390px
    
*   768px
    
*   1024px
    
*   1440px
    

Capture the four primary routes.

Use the same viewport sizes after migration.

Compare:

*   Layout
    
*   Typography
    
*   Persian text direction
    
*   Colors
    
*   Spacing
    
*   Image crops
    
*   Hero composition
    
*   Video behavior
    
*   Navigation
    
*   Menu cards and rows
    
*   Event cards
    
*   Gallery categories
    
*   Reservation form
    
*   Footer
    
*   Responsive breakpoints
    

Do not replace the current visual identity with a generic modern template.

Do not simplify the cinematic design.

Do not remove visual details to make the React implementation easier.

If an existing visual issue is discovered, document it separately. Do not silently redesign it.

PHASE 8 — Performance, Accessibility, and Technical Quality
===========================================================

Preserve and improve the existing technical quality.

Required:

*   Semantic HTML
    
*   Correct Persian RTL behavior
    
*   Keyboard accessibility
    
*   Accessible names and labels
    
*   Visible focus states
    
*   Reduced-motion support
    
*   Accessible form validation
    
*   Responsive images
    
*   Lazy loading where appropriate
    
*   Video loading and playback fallbacks
    
*   Avoid unnecessary re-renders
    
*   Avoid unnecessary dependencies
    
*   Avoid large unnecessary JavaScript bundles
    
*   Avoid blocking the initial page render
    
*   Preserve existing media optimization
    
*   Correct description-list semantics
    
*   No horizontal overflow
    
*   No broken assets
    
*   No console errors
    

Use the installed React and accessibility skills to review the implementation.

Do not claim WCAG compliance without appropriate testing.

PHASE 9 — Testing and Verification
==================================

Testing is mandatory.

Use the installed browser-testing skill and available browser tools.

If Playwright is appropriate, use it for browser-level regression testing.

Do not install multiple overlapping testing frameworks.

Required checks
---------------

### Build

*   Production build succeeds.
    
*   TypeScript checks succeed.
    
*   No unresolved imports.
    
*   No missing assets.
    
*   No broken routes.
    

### Route checks

Verify:

*   Home
    
*   Menu
    
*   Events
    
*   Jewelry gallery
    
*   Events alias/preview route
    
*   Relevant legacy URLs
    

### Interaction checks

Test:

*   Intro behavior
    
*   Escape key
    
*   Mobile navigation
    
*   Search
    
*   Featured menu tabs
    
*   All menu category filters
    
*   Events category/hash navigation
    
*   Event reservation preselection
    
*   Jewelry audience selection
    
*   Jewelry category navigation
    
*   Jewelry search
    
*   Browser history behavior
    
*   Reservation validation
    
*   Reservation demo success
    
*   Reduced-motion behavior
    

### Responsive checks

Use:

*   320px
    
*   390px
    
*   768px
    
*   1024px
    
*   1440px
    

### Content parity checks

Verify:

*   9 menu categories
    
*   54 menu items
    
*   14 homepage featured menu items
    
*   4 event cards/programs
    
*   3 event panels
    
*   7 jewelry audience categories
    

Compare migrated content against the original source.

No missing or duplicated content is acceptable.

### Regression checks

Verify that:

*   Existing URLs remain usable.
    
*   Existing query/hash behavior is preserved.
    
*   Existing media and image credits remain available.
    
*   No original functionality was accidentally removed.
    
*   The site can still be deployed as a static frontend.
    
*   GitHub Pages base path is configured correctly.
    

PHASE 10 — Cleanup and Documentation
====================================

After migration and successful verification:

1.  Identify old HTML/CSS/JS files that are no longer active.
    
2.  Identify duplicated implementations.
    
3.  Identify old Tailwind CLI configuration that is no longer required.
    
4.  Remove obsolete files only after confirming they are not used by any route, build, deployment, or documentation.
    
5.  Preserve useful original assets and attribution records.
    
6.  Do not delete reference files without a clear reason.
    
7.  Update README with the new framework, installation, development, build, and deployment instructions.
    
8.  Update documentation that describes the old static architecture.
    
9.  Document the new frontend architecture.
    
10.  Document how future Django API integration should be connected.
    

Do not remove the audit document.

Keep docs/backend-admin-audit.md as the original discovery record.

Required Deliverables
=====================

1\. Migrated frontend
---------------------

A working React + Vite + TypeScript application using Tailwind CSS v4.

All existing public website features must be migrated.

2\. Skill installation report
-----------------------------

Create:

docs/frontend-migration-skills.md

Include:

*   Installed skills
    
*   Skill names
    
*   GitHub URLs
    
*   Verified repository stars at installation time
    
*   Install counts if available
    
*   Licenses
    
*   Why each skill was selected
    
*   Which agents used each skill
    
*   Any skills that could not be installed
    

3\. Architecture decision record
--------------------------------

Create:

docs/frontend-architecture.md

Include:

*   Framework choice
    
*   Why React + Vite was selected
    
*   Why alternatives were rejected
    
*   Routing strategy
    
*   Component structure
    
*   Data/content structure
    
*   Tailwind design system
    
*   Future Django integration boundary
    
*   Static deployment strategy
    

4\. Migration completion report
-------------------------------

Create:

docs/frontend-migration-report.md

Include:

*   Original features migrated
    
*   Routes preserved
    
*   Content counts verified
    
*   Features that changed and why
    
*   Tests executed
    
*   Build results
    
*   Responsive checks
    
*   Accessibility checks
    
*   Known limitations
    
*   Remaining work before backend/admin implementation
    

Final Acceptance Criteria
=========================

The migration is complete only when:

*   All four primary public routes work.
    
*   Existing legacy and alias routes are handled.
    
*   All original features are preserved.
    
*   All 54 menu items and their prices are preserved.
    
*   All 14 featured menu entries are preserved.
    
*   All 4 events and 3 event panels are preserved.
    
*   All 7 jewelry categories are preserved.
    
*   All reservation form behavior is preserved as a demo.
    
*   Search and navigation work.
    
*   Responsive behavior is verified.
    
*   Tailwind CSS v4 is the unified styling system.
    
*   The frontend uses React, Vite, and TypeScript.
    
*   The production build succeeds.
    
*   No backend or admin panel has been implemented.
    
*   The frontend is ready for future Django REST Framework integration.
    
*   Relevant skills were researched, installed, and actually used.
    
*   The required documentation files exist and have been reviewed.
    

Final Response
--------------

When finished, provide:

1.  The selected frontend stack.
    
2.  The skills installed and their GitHub links.
    
3.  The agents used.
    
4.  The main routes and features migrated.
    
5.  Build and test results.
    
6.  The exact paths of the three documentation deliverables.
    
7.  Any remaining blockers.
    

Do not claim completion if any acceptance criterion remains unmet.

If the migration cannot be completed safely, stop at the relevant boundary, preserve the current working state, and provide a precise report of what remains.