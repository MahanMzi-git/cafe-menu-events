# Migration browser QA

Production build served locally on port 5189. Checks used Chrome through the authorized browser connector. Temporary viewport overrides were reset afterward.

## Responsive samples

| Surface | Viewports | Observed result |
| --- | --- | --- |
| Menu, events, gallery | available narrow Chrome viewport plus prior 320×800, 390×844, 768×1024, 1024×768, 1440×900 samples | Rendered screenshots reviewed for all four surfaces; no visible clipping in the current mobile view and no broken loaded images |
| Home opening | 320×800, 390×844, 768×1024, 1024×768, 2560×960, 3440×1440 | Centered opening; zero horizontal overflow |
| Home expanded scene | 390×844, 768×1024, 1024×768, 1280×576, 2560×960, 3440×1440 | Video frame covers scene; Persian title visible; zero horizontal overflow |
| Home scene exit | 1280×576 | Header exits with hero; menu follows scene |

At 390×844 and scroll Y≈211, the media frame extends from approximately -1px to 845px and the Persian title is centered at Y422. At 768×1024 and scroll Y512, frame bounds are approximately -1px to 1025px and the title center is Y512. At 1280×576 and scroll Y288, frame bounds are approximately -1px to 577px and title center is Y288. At 3440×1440 and scroll Y1190, the expanded frame covers the scene while it begins exiting; no horizontal overflow occurs. The approved revisit completed the 2560×960 sample: at scroll Y480 the frame spans X≈-1.17 to 2545.83 across the 2544.67px scene and Y≈-393.81 to 1353.81 across its 960px height. At Y400 the title was centered at Y480 with zero horizontal overflow.

The gallery hero at 1440×900 ends around Y700 with its headline visible above the fold. On phones its image is 300px high and the headline remains visible. The 320px header and guest controls fit without the earlier 15px overflow.

## Interaction checks

- Event music filtering yields the music card and updates its fragment.
- Event reservation links dismiss the intro, preselect the program, and position the reservation section below the header.
- Submitting fictional local demo input shows the selected program and explicitly states that no real booking was created.
- Search for چای مراکشی links to `/menu.html#tea-5`; the destination settles near 80px below the viewport top.
- Gallery audience selection updates query/fragment and category content. Category selection opens its collection. Back removes that collection while retaining the prior audience.
- Arrow keys move both focus and selected state in event and gallery tabs.
- Navigating from a scrolled gallery to the menu settles at scroll Y0.
- `/events-curves.html` renders the events surface.
- The dedicated preview at `127.0.0.1:5189` was reopened after local-origin authorization; rendered screenshots were captured for home, menu, events, and gallery.
- The nested `/cafe-menu-events-main/events.html?event=program-music#reserve` alias redirected to `/events.html?event=program-music#reserve` with query and fragment preserved.
- Browser console inspection returned no page-level errors. The only warnings were emitted by the browser extension rather than the site.
- The approved revisit confirmed actual hero playback (readyState 4, paused false), pausing after reservation navigation moved it offscreen, and resuming on return to the hero.
- With the espresso filter active, searching for چای مراکشی and selecting its result restored all 54 items, closed search, and positioned `#tea-5` at Y≈79.85px. The browser title remained the menu title. The revisit recorded no browser console errors.
- The final parity suite compares all 54 legacy menu names/prices, all 13 available favorite ingredient descriptions, stable event IDs plus title-link compatibility, and all three nested legacy redirect aliases at both deployment bases.

## Limits

Follow-up automated coverage: five component tests exercise media preference and visibility transitions with controlled media/observer APIs. These are regression checks, not an actual OS-setting browser pass. A sixth integration test exercises a search fragment while the destination is hidden by an active menu filter. The browser revisit succeeded after renewed explicit permission and verified the playback and search results above. Viewport overrides were reset and the temporary tab closed.

This is representative interaction and viewport QA, not exhaustive visual regression, contrast certification, or every-browser testing. Offscreen lazy media were not all visited. Live reduced-motion OS toggling was not exercised. Existing fallback images remain documented in the migration report.
