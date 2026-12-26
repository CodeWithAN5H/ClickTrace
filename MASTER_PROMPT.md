# PROJECT: CLICKTRACE
## Build a complete, functional Chromium browser extension — V1

You are a senior software engineer specializing in browser extensions, TypeScript, React and browser history systems.

Your task is to independently design, implement and test ClickTrace.

This is a real software product, not a UI prototype.

## 1. Product vision

ClickTrace is a local-first browsing journey memory system.

Traditional browser history records individual URLs.

ClickTrace records the relationships between browsing activities and helps users reconstruct how they discovered a particular website, tool, article or resource.

Example journey:

Google Search → Reddit Discussion → GitHub Repository → Documentation.

The user should later be able to search:

"That GitHub repository I found through a Reddit discussion about Python."

ClickTrace should help identify the relevant browsing journey.

## 2. Technology stack

- Chromium browser extension.
- Manifest V3.
- TypeScript.
- React.
- CSS.
- IndexedDB for persistent local storage.
- Chrome Extension APIs.
- Local search and relevance-ranking engine.

Target Chrome and Microsoft Edge compatibility.

Do not introduce a backend or external AI API.

Everything must work offline after installation.

## 3. Core functionality

### A. Browsing activity tracking

Record relevant navigation events, including:

- URL.
- Page title.
- Domain.
- Timestamp.
- Tab ID.
- Navigation type.
- Referrer information when available.
- Previous and next navigation relationships.

Use the appropriate Chrome APIs.

Track navigation within tabs and across newly opened tabs.

Avoid treating every refresh as an entirely new discovery.

Handle redirects, duplicate events and SPA navigation carefully.

Respect browser API limitations. Never claim to know a user's complete browsing journey when the browser does not expose the necessary information.

### B. Journey reconstruction engine

Build a system that groups related browsing activities into journeys.

For example:

Search engine → Discussion forum → External link → Destination.

Use:
- Temporal proximity.
- Referrer relationships.
- Tab relationships.
- Navigation sequences.
- Domain relationships.

Do not simply group every website visited within a fixed time interval.

Implement reasonable heuristics and document their limitations.

### C. Search engine

Implement a useful local search engine.

Users should be able to search using:
- Website names.
- URLs.
- Page titles.
- Domains.
- Keywords.
- Descriptions of remembered journeys.

Example queries:
- "That tutorial I found on Reddit."
- "The GitHub project about Flutter."
- "A website about password managers I visited last week."

Start with full-text search, tokenization, relevance scoring and fuzzy matching.

Do not pretend semantic AI search exists if it has not been implemented.

### D. Journey explorer

Build a full-page interface displaying:

- Recent journeys.
- Journey timelines.
- Websites visited.
- Connection relationships.
- Search results.
- Journey details.

Users should be able to open the original destination and inspect the journey that led to it.

### E. Data management

Implement:
- IndexedDB persistence.
- Data deletion.
- Clear-history controls.
- Configurable retention.
- Export and import of ClickTrace data.
- Database versioning and migrations.

Handle empty databases and corrupted or outdated records gracefully.

## 4. Design direction

I want ClickTrace to feel like a premium developer-oriented product.

Visual direction:
- Dark, sophisticated interface.
- Charcoal and near-black surfaces.
- Restrained accent colors.
- Excellent typography.
- Clean layouts.
- Smooth transitions.
- Interactive timeline visualization.
- Clear hierarchy.

Avoid generic AI-generated dashboard aesthetics.

The interface should be genuinely usable, not just visually attractive.

Build:
1. Compact browser popup.
2. Full-page history explorer.
3. Search interface.
4. Journey detail view.
5. Settings and privacy controls.

## 5. Privacy and permissions

Privacy is a core product requirement.

- Keep browsing records locally.
- No external analytics.
- No telemetry.
- No external API calls.
- Request only necessary permissions.
- Clearly communicate what is tracked.
- Provide pause-tracking functionality.
- Exclude incognito browsing by default.
- Allow users to exclude selected domains.
- Avoid storing sensitive form data, passwords or page contents.
- Never inject scripts into websites unnecessarily.

Pay special attention to Manifest V3 service worker lifecycle and IndexedDB persistence.

## 6. Testing

Actually test the extension.

Test these scenarios:

1. Navigate between several websites.
2. Open links in new tabs.
3. Navigate through search results.
4. Follow external links from discussion forums.
5. Refresh pages.
6. Visit the same domain repeatedly.
7. Close and reopen tabs.
8. Restart the browser.
9. Search for previous browsing journeys.
10. Delete stored data.
11. Pause and resume tracking.
12. Exclude selected domains.

Verify that the extension correctly persists data across browser restarts.

Do not fake search results or use static mock journeys in the final build.

## 7. Time constraints

Available development time: approximately 2–3 hours.

Prioritize:
1. Reliable event tracking.
2. Persistent storage.
3. Journey reconstruction.
4. Useful search.
5. Functional UI.
6. Testing.

Do not spend the entire session perfecting animations.

If a feature is too ambitious, implement a smaller working version and document what remains.

Never sacrifice core functionality to claim that every feature is complete.

## 8. Final deliverables

- Complete source code.
- Installable unpacked Chromium extension.
- README with installation instructions.
- Permission and privacy documentation.
- Test results.
- Known limitations.
- Clear development summary.

Make the project easy to run locally.

Do not modify unrelated projects or repositories.

## 9. Definition of done

I should be able to:

1. Install ClickTrace in Chrome or Edge.
2. Browse several websites normally.
3. Have ClickTrace record browsing activity.
4. Close and reopen the browser.
5. Search for a website using a description of how I discovered it.
6. View the reconstructed journey.
7. Open the destination website.

Start by inspecting the workspace and checking the available browser and development environment.

Then build the complete V1 autonomously.

## 10. Premium UI/UX — Design is a major priority

The entire ClickTrace experience must have a distinctive, polished visual identity.

### Design philosophy
Create an interface that feels:
- Glassy and translucent.
- Smooth and fluid.
- Dynamic and interactive.
- Minimal and uncluttered.
- Professional and sophisticated.
- Premium without being flashy.

### Visual language

Use:
- Layered translucent surfaces.
- Carefully controlled backdrop blur.
- Subtle glass borders and reflections.
- Deep charcoal backgrounds.
- Soft lighting and restrained accent colors.
- Sophisticated typography.
- Consistent spacing and alignment.
- Subtle shadows and depth.

Glass effects should create genuine visual depth, not make text or controls difficult to read.

### Motion and interactions

Implement:
- Smooth page transitions.
- Fluid panel and modal animations.
- Subtle hover and focus responses.
- Animated journey timeline transitions.
- Smooth search-result appearances.
- Interactive graph nodes with polished feedback.
- Carefully animated loading and empty states.
- Responsive micro-interactions throughout.

Motion should feel natural and intentional. Avoid excessive bouncing, unnecessary movement or distracting animations.

Respect `prefers-reduced-motion`.

### Layout

The main experience should include:

1. **Overview:** Recent journeys, activity summary and quick search.
2. **Explore:** Interactive visual browsing journey explorer.
3. **Search:** Prominent search interface with useful filters.
4. **Journey details:** A beautiful chronological view of how a destination was discovered.
5. **Settings:** Privacy, tracking controls and data management.

The browser popup should remain compact and practical. The full-page explorer should provide the richer visual experience.

### Important design restrictions

Avoid:
- Generic AI-generated dashboard layouts.
- Excessive gradients.
- Excessive neon colors.
- Overused glowing effects.
- Glassmorphism everywhere without purpose.
- Giant rounded cards.
- Cluttered navigation.
- Unnecessary decorative graphics.

Do not simply apply blur and transparency to a generic template.

Create a coherent visual identity specifically for ClickTrace.

### Quality requirement

Before considering the UI complete:
- Inspect every screen.
- Check typography and spacing consistency.
- Test all interactions.
- Check desktop and compact popup layouts.
- Ensure glass effects remain readable.
- Eliminate placeholder elements.
- Verify transitions do not interfere with functionality.

The final result should look and feel like a carefully designed commercial software product.