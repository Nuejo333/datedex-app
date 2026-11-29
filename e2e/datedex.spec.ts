/**
 * @module e2e/datedex.spec
 * Mobile-viewport (390x844) Playwright E2E suite verifying Map-first default launch,
 * pointer-anchored flag + initials pins (no score), proximity cluster zoom-to-expand,
 * removal of search/drop-pin/manual-coord/search-area controls, bottom-left `+` button,
 * 3-item floating glassmorphic dock (Pokédex, Map, Rizz AI), top-header Import button,
 * Settings Vault, sticky Sponsored banner, offline IndexedDB persistence, Discreet mode, and Pro gate.
 */
import { expect, test } from '@playwright/test';

test.describe('Datédex Mobile PWA E2E', () => {
  test('opens directly on Map tab with clean map pins, clustering, left + button, floating dock, and Settings Vault', async ({
    page,
  }) => {
    await page.goto('/');

    // 1. Signed-out launch opens directly on the Map tab with pure-black theme, sticky top chrome & 3-item floating dock
    await expect(page.getByRole('heading', { name: 'Welcome to Datédex' })).toHaveCount(0);
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    const stickyTop = page.getByTestId('sticky-top-chrome');
    // Top stats bar has 3 core cards (Dates, Countries, Avg /10) and NO Dates2Bed
    await expect(stickyTop.getByTestId('hud-dates')).toHaveText('0');
    await expect(stickyTop.getByTestId('hud-countries')).toHaveText('0');
    await expect(stickyTop.getByTestId('hud-avg-rating')).toBeVisible();
    await expect(stickyTop.getByTestId('hud-dates2bed')).toHaveCount(0);
    await expect(stickyTop.getByText('Dates2Bed')).toHaveCount(0);
    await expect(stickyTop.getByTestId('ad-banner-slot')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Hide HUD' })).toHaveCount(0);

    // Top-header Import button sits immediately to the left of Discreet
    const importBtn = stickyTop.getByRole('button', { name: 'Import' });
    const discreetBtn = stickyTop.getByRole('button', { name: 'Discreet' });
    await expect(importBtn).toBeVisible();
    const importBox = await importBtn.boundingBox();
    const discreetBox = await discreetBtn.boundingBox();
    expect(importBox).not.toBeNull();
    expect(discreetBox).not.toBeNull();
    expect((importBox?.x ?? 0) + (importBox?.width ?? 0)).toBeLessThanOrEqual(
      (discreetBox?.x ?? 0) + 1,
    );

    // Floating dock has 4 tabs in order (Pokédex, Map, Rizz AI, Stats) — zero Vault or Import
    const floatingDock = page.getByTestId('floating-dock');
    await expect(floatingDock.getByRole('button')).toHaveCount(4);
    await expect(floatingDock.getByRole('button', { name: 'Pokédex' })).toBeVisible();
    await expect(floatingDock.getByRole('button', { name: 'Map' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const rizzDockBtn = floatingDock.getByRole('button', { name: 'Rizz AI' });
    const statsDockBtn = floatingDock.getByRole('button', { name: 'Stats' });
    await expect(rizzDockBtn).toBeVisible();
    await expect(statsDockBtn).toBeVisible();
    // Stats tab sits immediately to the right of Rizz AI
    const rizzDockBox = await rizzDockBtn.boundingBox();
    const statsDockBox = await statsDockBtn.boundingBox();
    expect(rizzDockBox).not.toBeNull();
    expect(statsDockBox).not.toBeNull();
    expect((rizzDockBox?.x ?? 0) + (rizzDockBox?.width ?? 0)).toBeLessThanOrEqual(
      (statsDockBox?.x ?? 0) + 2,
    );
    await expect(floatingDock.getByRole('button', { name: 'Vault' })).toHaveCount(0);
    await expect(floatingDock.getByRole('button', { name: 'Import' })).toHaveCount(0);

    // Viewport height shifts on Map WITHOUT an active text input (e.g. Safari toolbar shift)
    // must NEVER hide the floating dock or floating '+' button
    const addBtnInitial = page.getByTestId('floating-add-button');
    await page.setViewportSize({ width: 390, height: 680 });
    await expect(floatingDock).toBeVisible();
    await expect(floatingDock).toHaveAttribute('data-keyboard-hidden', 'false');
    await expect(addBtnInitial).toBeVisible();
    await expect(addBtnInitial).toHaveAttribute('data-keyboard-hidden', 'false');
    await page.setViewportSize({ width: 390, height: 844 });

    // Map region fills remaining viewport cleanly beneath sticky-top-chrome with ZERO page-level vertical scrolling
    const mapRegion = page.getByRole('region', { name: 'Datédex Monochrome 3D Map' });
    await expect(mapRegion).toBeVisible();
    const mapViewportMetrics = await page.evaluate(() => {
      const docEl = document.documentElement;
      const topChrome = document.querySelector('[data-testid="sticky-top-chrome"]') as HTMLElement | null;
      const mapSection = document.querySelector('[data-testid="datedex-map-section"]') as HTMLElement | null;
      const topRect = topChrome?.getBoundingClientRect();
      const mapRect = mapSection?.getBoundingClientRect();
      return {
        verticalOverflow: docEl.scrollHeight - docEl.clientHeight,
        horizontalOverflow: docEl.scrollWidth - docEl.clientWidth,
        topBottom: topRect ? Math.round(topRect.bottom) : 0,
        mapTop: mapRect ? Math.round(mapRect.top) : 0,
        mapBottom: mapRect ? Math.round(mapRect.bottom) : 0,
        viewportHeight: window.innerHeight,
      };
    });
    expect(mapViewportMetrics.verticalOverflow).toBeLessThanOrEqual(1);
    expect(mapViewportMetrics.horizontalOverflow).toBeLessThanOrEqual(1);
    expect(Math.abs(mapViewportMetrics.mapTop - mapViewportMetrics.topBottom)).toBeLessThanOrEqual(2);
    expect(Math.abs(mapViewportMetrics.mapBottom - mapViewportMetrics.viewportHeight)).toBeLessThanOrEqual(2);

    // Mini top-left 'X' dismiss button hides Sponsored banner on current tab (Map expands with zero scroll)
    // and resets automatically when navigating to another tab
    const dismissAdBtn = stickyTop.getByTestId('ad-banner-dismiss');
    await expect(dismissAdBtn).toBeVisible();
    await dismissAdBtn.click();
    await expect(stickyTop.getByTestId('ad-banner-slot')).toHaveCount(0);
    const mapOverflowAfterDismiss = await page.evaluate(
      () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
    );
    expect(mapOverflowAfterDismiss).toBeLessThanOrEqual(1);

    await floatingDock.getByRole('button', { name: 'Pokédex' }).click();
    await expect(stickyTop.getByTestId('ad-banner-slot')).toBeVisible();
    await floatingDock.getByRole('button', { name: 'Map' }).click();
    await expect(stickyTop.getByTestId('ad-banner-slot')).toBeVisible();

    await expect(mapRegion.getByRole('searchbox')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Toggle drop pin mode/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Manual latitude and longitude/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Search this area/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Disable 3D buildings' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Zoom out' })).toBeVisible();

    // Floating '+' New Date button sits on the bottom-left with safe clearance above the floating dock
    const addBtn = page.getByRole('button', { name: 'Log new connection' });
    await expect(addBtn).toBeVisible();
    await expect(addBtn).toHaveCSS(
      'background-color',
      /^(oklch\(0\.577 0\.245 27\.325\)|rgb\(220, 38, 38\))$/,
    );
    const addBox = await addBtn.boundingBox();
    const dockBox = await floatingDock.boundingBox();
    expect(addBox).not.toBeNull();
    expect(dockBox).not.toBeNull();
    expect(addBox?.x ?? 999).toBeLessThan(80);
    expect((addBox?.y ?? 999) + (addBox?.height ?? 0)).toBeLessThanOrEqual((dockBox?.y ?? 0) + 1);

    // 2. Log first connection ("Julia Vance", Milan IT) using the bottom-left '+' button
    await addBtn.click();
    await expect(page.getByRole('heading', { name: 'New Connection' })).toBeVisible();

    // Verify New Connection modal renders as a tall comfortable pure-black mobile sheet (not a cramped sliver)
    const editorDialog = page.getByTestId('pin-editor-dialog');
    await expect(editorDialog).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    const editorScrollBody = page.getByTestId('pin-editor-scroll-body');
    const editorHeader = page.getByTestId('pin-editor-header');
    const editorFooter = page.getByTestId('pin-editor-footer');
    const dialogBox = await editorDialog.boundingBox();
    const scrollBox = await editorScrollBody.boundingBox();
    const headerBox = await editorHeader.boundingBox();
    const footerBox = await editorFooter.boundingBox();
    expect(dialogBox).not.toBeNull();
    expect(scrollBox).not.toBeNull();
    expect(headerBox).not.toBeNull();
    expect(footerBox).not.toBeNull();
    // On 390x844 mobile viewport, 90dvh dialog should be ~760px tall with >=450px scrollable form area
    expect(dialogBox?.height ?? 0).toBeGreaterThanOrEqual(650);
    expect(dialogBox?.width ?? 0).toBeGreaterThanOrEqual(350);
    expect(scrollBox?.height ?? 0).toBeGreaterThanOrEqual(450);
    expect((footerBox?.y ?? 0) + (footerBox?.height ?? 0)).toBeLessThanOrEqual(844);
    await expect(editorFooter.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await expect(editorFooter.getByRole('button', { name: 'Save #1' })).toBeVisible();

    // Subtitle lives inside the scrollable body (NOT pinned in header) and scrolls out of view naturally
    await expect(editorHeader.getByTestId('pin-editor-subtitle')).toHaveCount(0);
    const editorSubtitle = editorScrollBody.getByTestId('pin-editor-subtitle');
    await expect(editorSubtitle).toBeVisible();
    const subtitleInitialBox = await editorSubtitle.boundingBox();
    expect(subtitleInitialBox).not.toBeNull();

    // Verify smooth single-container vertical scroll properties, ZERO horizontal overflow,
    // >= 16px mobile form inputs (preventing iOS Safari auto-zoom), full scrollability to lower
    // sections, pinned header/footer stability, and drag-dismiss safety on mobile
    await expect(editorDialog).toHaveCSS('overflow-x', 'hidden');
    await expect(editorDialog).toHaveCSS('touch-action', 'manipulation');
    await expect(editorScrollBody).toHaveCSS('overflow-x', 'hidden');
    await expect(editorScrollBody).toHaveCSS('overflow-y', 'auto');
    await expect(editorScrollBody).toHaveCSS('overscroll-behavior-x', 'none');
    await expect(editorScrollBody).toHaveCSS('overscroll-behavior-y', 'contain');
    await expect(editorScrollBody).toHaveCSS('touch-action', 'pan-y');

    const modalOverflowAndFonts = await editorDialog.evaluate((dialogEl) => {
      const bodyEl = dialogEl.querySelector('[data-testid="pin-editor-scroll-body"]') as HTMLElement;
      const sections = Array.from(bodyEl.querySelectorAll(':scope > section')) as HTMLElement[];
      const maxSectionOverflow = sections.reduce(
        (max, sec) => Math.max(max, sec.scrollWidth - sec.clientWidth),
        0,
      );
      const controls = Array.from(
        dialogEl.querySelectorAll('input:not([type="range"]):not([type="file"]):not([type="checkbox"]), select, textarea'),
      ) as HTMLElement[];
      const minFontSizePx = controls.reduce(
        (min, ctrl) => Math.min(min, parseFloat(getComputedStyle(ctrl).fontSize)),
        Infinity,
      );
      return {
        dialogOverflow: dialogEl.scrollWidth - dialogEl.clientWidth,
        bodyOverflow: bodyEl.scrollWidth - bodyEl.clientWidth,
        maxSectionOverflow,
        minFontSizePx,
      };
    });
    expect(modalOverflowAndFonts.dialogOverflow).toBeLessThanOrEqual(1);
    expect(modalOverflowAndFonts.bodyOverflow).toBeLessThanOrEqual(1);
    expect(modalOverflowAndFonts.maxSectionOverflow).toBeLessThanOrEqual(1);
    expect(modalOverflowAndFonts.minFontSizePx).toBeGreaterThanOrEqual(16);

    const scrollMetrics = await editorScrollBody.evaluate((el) => {
      const initialScrollHeight = el.scrollHeight;
      const initialClientHeight = el.clientHeight;
      el.scrollTop = el.scrollHeight;
      return {
        scrollHeight: initialScrollHeight,
        clientHeight: initialClientHeight,
        scrollTopAfterBottom: el.scrollTop,
      };
    });
    expect(scrollMetrics.scrollHeight).toBeGreaterThan(scrollMetrics.clientHeight + 400);
    expect(scrollMetrics.scrollTopAfterBottom).toBeGreaterThan(300);

    // Lower sections (Section 5 & Section 6) are reachable above the pinned footer, while header/footer stay pinned
    // and the subtitle scrolls up out of view above the header bottom edge
    const section6Box = await page.getByTestId('pin-section-6').boundingBox();
    const subtitleAfterScrollBox = await editorSubtitle.boundingBox();
    const headerBoxAfterScroll = await editorHeader.boundingBox();
    const footerBoxAfterScroll = await editorFooter.boundingBox();
    expect(section6Box).not.toBeNull();
    expect(section6Box?.y ?? 9999).toBeLessThan(footerBoxAfterScroll?.y ?? 0);
    expect(subtitleAfterScrollBox?.y ?? 9999).toBeLessThan(subtitleInitialBox?.y ?? 0);
    expect(Math.abs((headerBoxAfterScroll?.y ?? 0) - (headerBox?.y ?? 0))).toBeLessThanOrEqual(2);
    expect(Math.abs((footerBoxAfterScroll?.y ?? 0) - (footerBox?.y ?? 0))).toBeLessThanOrEqual(2);

    // Dragging inside the modal body toward the edge must NOT dismiss the dialog
    const dragStartX = (scrollBox?.x ?? 20) + 120;
    const dragStartY = (scrollBox?.y ?? 150) + 260;
    await page.mouse.move(dragStartX, dragStartY);
    await page.mouse.down();
    await page.mouse.move(4, dragStartY - 140, { steps: 6 });
    await page.mouse.up();
    await expect(editorDialog).toBeVisible();

    // Scroll back to top and simulate mobile on-screen keyboard opening (viewport shrinks 844 -> 480)
    await editorScrollBody.evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.getByLabel('Name *').focus();
    await page.setViewportSize({ width: 390, height: 480 });
    await expect(editorFooter).toBeHidden();
    await expect(floatingDock).toBeHidden();
    await expect(addBtn).toBeHidden();
    const keyboardOpenScrollBox = await editorScrollBody.boundingBox();
    expect(keyboardOpenScrollBox?.height ?? 0).toBeGreaterThanOrEqual(320);

    // Focusing a lower textarea ('Highlights & Memories') while the mobile keyboard is open
    // automatically scrolls & centers the field cleanly inside the visible scroll container
    const highlightsField = page.getByLabel('Highlights & Memories');
    await highlightsField.focus();
    await page.waitForTimeout(320);
    const centeredFieldMetrics = await editorScrollBody.evaluate((scrollEl) => {
      const textarea = scrollEl.querySelector('#pin-highlights') as HTMLElement | null;
      const scrollRect = scrollEl.getBoundingClientRect();
      const fieldRect = textarea?.getBoundingClientRect();
      return {
        scrollTop: scrollEl.scrollTop,
        fieldTop: fieldRect?.top ?? -1,
        fieldBottom: fieldRect?.bottom ?? 9999,
        scrollTopEdge: scrollRect.top,
        scrollBottomEdge: scrollRect.bottom,
      };
    });
    expect(centeredFieldMetrics.scrollTop).toBeGreaterThan(200);
    expect(centeredFieldMetrics.fieldTop).toBeGreaterThanOrEqual(centeredFieldMetrics.scrollTopEdge - 20);
    expect(centeredFieldMetrics.fieldBottom).toBeLessThanOrEqual(centeredFieldMetrics.scrollBottomEdge + 20);

    // Dismissing the mobile keyboard restores the modal action footer, floating dock, and '+' button
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(editorFooter).toBeVisible();
    await expect(floatingDock).toBeVisible();
    await expect(addBtn).toBeVisible();
    await editorScrollBody.evaluate((el) => {
      el.scrollTop = 0;
    });

    await expect(page.getByTestId('pin-section-2').getByRole('searchbox')).toHaveCount(0);
    await expect(page.getByTestId('zero-cloud-badge')).toContainText(
      'Stored on Device Only · Zero Cloud Upload',
    );

    await page.getByLabel('Name *').fill('Julia Vance');
    await page.getByLabel(/Main Roots/i).selectOption('IT');

    // Add 2nd heritage root (Spain) so we can verify Main vs Main + 2nd nationality pins on Map
    await page.getByTestId('add-heritage-root-btn').click();
    await page.getByLabel('2nd Roots').selectOption('ES');

    // City inputs show ZERO suggestion dropdown before typing, then show matching typeahead proposals
    const birthCityInput = page.getByRole('combobox', { name: 'City Where They Were Born' });
    await birthCityInput.click();
    await expect(page.getByTestId('pin-birth-city-suggestions')).toHaveCount(0);
    await birthCityInput.fill('Olb');
    await expect(page.getByTestId('pin-birth-city-suggestions')).toContainText('Olbia — Sardinia');
    await birthCityInput.fill('Mil');
    await page.getByTestId('pin-birth-city-suggestions').getByRole('option', { name: /Milan — Lombardy/ }).click();

    const livingCityInput = page.getByRole('combobox', { name: 'City Where They Live' });
    await livingCityInput.fill('Lon');
    await page.getByTestId('pin-living-city-suggestions').getByRole('option', { name: /London/ }).click();

    await page.getByLabel('Date We Met (First Date) *').fill('2026-10-10');
    await page.getByLabel('Total Spent on Dates').fill('120');
    await page.getByLabel('Intimacy Level').selectOption('sex');
    await page.getByLabel('Dates2Bed (Dates to Intimacy)').selectOption('1');
    await page.getByLabel('First Intimate Date').fill('2026-10-15');
    await page.getByLabel('The Story / How It Went').fill('Brera espresso');
    await page.getByRole('button', { name: 'Save #1' }).click();

    // Close frequency-capped free-tier interstitial if opened
    const dismissInterstitial = page.getByRole('button', { name: 'Dismiss sponsored modal' });
    if (await dismissInterstitial.isVisible()) {
      await dismissInterstitial.click();
    }

    await expect(page.getByTestId('hud-dates')).toHaveText('1');
    await expect(page.getByTestId('hud-countries')).toHaveText('1');

    // 3. Verify IndexedDB persistence across reload & single pin renders flag + initials ONLY (no score)
    await page.reload();
    await expect(page.getByTestId('hud-dates')).toHaveText('1');
    await expect(page.getByTestId('floating-dock').getByRole('button', { name: 'Map' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(mapRegion).toBeVisible();
    const singlePin = mapRegion.locator('[data-pin-shape="teardrop"]').first();
    await expect(singlePin).toBeVisible();
    await expect(singlePin).toContainText('🇮🇹');
    await expect(singlePin).toContainText('JV');
    await expect(singlePin).not.toContainText('Julia');
    await expect(singlePin).not.toContainText('★');
    await expect(singlePin).not.toContainText('4.5');

    // Tapping a map pin opens the compact square contact preview card (NOT the full editor)
    await singlePin.click();
    const previewCard = page.getByTestId('map-pin-preview-card');
    await expect(previewCard).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Edit Connection' })).toHaveCount(0);
    const previewBox = await previewCard.boundingBox();
    expect(previewBox).not.toBeNull();
    expect(Math.abs((previewBox?.width ?? 0) - (previewBox?.height ?? 0))).toBeLessThanOrEqual(4);
    expect(previewBox?.width ?? 999).toBeLessThanOrEqual(270);
    await expect(previewCard).toContainText('Julia Vance');
    await expect(previewCard).toContainText('Milan');
    await expect(previewCard).toContainText('London');
    await page.getByTestId('map-preview-close').click();
    await expect(previewCard).toHaveCount(0);

    // Nationality scope filter: Main nationality only (1 pin) -> Main + 2nd nationality (2 pins for IT + ES)
    await page.getByTestId('map-nationality-scope').selectOption('main_and_second');
    // At low globe zoom Milan & Madrid may cluster into 2; expand if clustered or check 2 pins directly
    const dualCluster = mapRegion.locator('[data-pin-shape="cluster-teardrop"]');
    if (await dualCluster.isVisible()) {
      await expect(dualCluster).toContainText('2');
      await dualCluster.click();
    }
    await expect(mapRegion.locator('[data-pin-shape="teardrop"]')).toHaveCount(2);
    await expect(mapRegion.locator('[data-nationality-role="secondary"]')).toHaveCount(1);
    await page.getByTestId('map-nationality-scope').selectOption('main');
    await expect(mapRegion.locator('[data-pin-shape="teardrop"]')).toHaveCount(1);
    await expect(mapRegion.locator('[data-nationality-role="secondary"]')).toHaveCount(0);

    // Recenter back to 3D globe zoom (wait for pin-tap flyTo animation, then recenter & wait for globe overview)
    const recenterBtn = page.getByRole('button', { name: 'Recenter to 3D globe' });
    const locateBtn = page.getByRole('button', { name: 'Locate me or recenter globe' });
    if (await recenterBtn.isVisible().catch(() => false)) {
      await recenterBtn.click();
      await expect(locateBtn).toBeVisible();
    } else {
      // Wait briefly in case live Mapbox flyTo from pin tap finishes zooming past zoom 4
      await page.waitForTimeout(1050);
      if (await recenterBtn.isVisible().catch(() => false)) {
        await recenterBtn.click();
        await expect(locateBtn).toBeVisible();
      }
    }

    // 4. Add a second nearby connection ("Elena", France -> Paris capital fallback) with an OLDER date
    //    -> live chronological badge recalculates to Save #1, clusters into 1 pin of 2, and zooms to expand
    await page.getByRole('button', { name: 'Log new connection' }).click();
    await page.getByLabel('Name *').fill('Elena');
    await page.getByLabel(/Main Roots/i).selectOption('FR');
    const metCityInput = page.getByRole('combobox', { name: 'City Where We Met' });
    await metCityInput.fill('Mad');
    await page.getByTestId('pin-met-city-suggestions').getByRole('option', { name: /Madrid/ }).click();
    await page.getByLabel('Date We Met (First Date) *').fill('2026-04-02');
    await expect(page.getByTestId('pin-chronological-badge')).toHaveText('#1 - 02/04/26');
    await page.getByRole('button', { name: 'Save #1' }).click();
    if (await dismissInterstitial.isVisible()) {
      await dismissInterstitial.click();
    }

    await expect(page.getByTestId('hud-dates')).toHaveText('2');
    const clusterPin = mapRegion.locator('[data-pin-shape="cluster-teardrop"]');
    await expect(clusterPin).toBeVisible();
    await expect(clusterPin).toContainText('2');
    await expect(clusterPin).toContainText('🇮🇹');
    await expect(clusterPin).toContainText('🇫🇷');

    // Clicking cluster zooms toward its center and expands into the 2 individual pins ("JV" & "E")
    await clusterPin.click();
    await expect(clusterPin).toHaveCount(0);
    await expect(mapRegion.locator('[data-pin-shape="teardrop"]')).toHaveCount(2);
    await expect(mapRegion).toContainText('JV');
    await expect(mapRegion).toContainText('E');

    // City filters on Map work across Born in (Milan -> JV), Lives in (London -> JV), and Met in (Madrid -> E)
    await page.getByTestId('map-city-dimension').selectOption('birthCity');
    await page.getByTestId('map-city-value').selectOption('Milan');
    await expect(mapRegion.locator('[data-pin-shape="teardrop"]')).toHaveCount(1);
    await expect(mapRegion).toContainText('JV');
    await expect(mapRegion).not.toContainText('🇫🇷');

    await page.getByTestId('map-city-dimension').selectOption('livingCity');
    await page.getByTestId('map-city-value').selectOption('London');
    await expect(mapRegion.locator('[data-pin-shape="teardrop"]')).toHaveCount(1);
    await expect(mapRegion).toContainText('JV');
    await expect(mapRegion).not.toContainText('🇫🇷');

    await page.getByTestId('map-city-dimension').selectOption('metCity');
    await page.getByTestId('map-city-value').selectOption('Madrid');
    await expect(mapRegion.locator('[data-pin-shape="teardrop"]')).toHaveCount(1);
    await expect(mapRegion).toContainText('🇫🇷');
    await expect(mapRegion).not.toContainText('JV');

    // Hide / Show Filters toggle collapses the map filter bar without losing active filter state
    const mapFiltersToggle = page.getByTestId('map-filters-toggle');
    await expect(mapFiltersToggle).toHaveText(/Hide Filters/);
    await mapFiltersToggle.click();
    await expect(page.getByTestId('map-filters-controls')).toHaveCount(0);
    await expect(page.getByTestId('map-filters-active-dot')).toBeVisible();
    await expect(mapRegion.locator('[data-pin-shape="teardrop"]')).toHaveCount(1);
    await expect(mapRegion).toContainText('🇫🇷');
    await mapFiltersToggle.click();
    await expect(page.getByTestId('map-filters-controls')).toBeVisible();
    await expect(page.getByTestId('map-city-dimension')).toHaveValue('metCity');
    await expect(page.getByTestId('map-city-value')).toHaveValue('Madrid');

    // Clear city filter on Map restores both pins
    await page.getByTestId('map-city-filter-clear').click();
    await expect(mapRegion.locator('[data-pin-shape="teardrop"]')).toHaveCount(2);

    // 5. On Map page, Discreet mode hides top statistics and map pin initials; sticky ad banner stays visible
    await page.getByRole('button', { name: 'Discreet' }).click();
    await expect(page.getByTestId('hud-stats-grid')).toHaveCount(0);
    await expect(page.getByTestId('sticky-top-chrome').getByTestId('ad-banner-slot')).toBeVisible();
    await expect(mapRegion).not.toContainText('JV');
    // Zoom out two steps from cluster-expansion zoom (6 -> 4) so Milan sits squarely inside the 390px canvas
    const zoomOutBtn = page.getByRole('button', { name: 'Zoom out' });
    await zoomOutBtn.click();
    await page.waitForTimeout(350);
    await zoomOutBtn.click();
    await page.waitForTimeout(450);
    await mapRegion.locator('[data-pin-shape="teardrop"][aria-label="Milan"]').click();
    const maskedPreview = page.getByTestId('map-pin-preview-card');
    await expect(maskedPreview).toBeVisible();
    await expect(maskedPreview).toContainText('Private Location');
    await expect(maskedPreview).not.toContainText('Julia Vance');
    await page.getByTestId('map-preview-close').click();

    // Navigate to Pokédex tab while Discreet mode is active -> top stats stay hidden, sticky ad banner visible & cards masked
    await page.getByTestId('floating-dock').getByRole('button', { name: 'Pokédex' }).click();
    await expect(page.getByTestId('hud-stats-grid')).toHaveCount(0);
    await expect(page.getByTestId('sticky-top-chrome').getByTestId('ad-banner-slot')).toBeVisible();
    await expect(page.getByTestId('pokedex-cards')).not.toContainText('Julia Vance');

    // Turn Discreet mode back off -> top stats and unmasked cards reappear in chronological order with Encounter & Intimacy dates
    await page.getByRole('button', { name: 'Active' }).click();
    await expect(page.getByTestId('hud-stats-grid')).toBeVisible();
    await expect(page.getByRole('heading', { name: /Rating Distribution/i })).toHaveCount(0);
    // Moved stats panels are no longer rendered on Pokédex
    await expect(page.getByRole('heading', { name: /World Coverage/i })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /Top Nationalities/i })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /Achievement Badges/i })).toHaveCount(0);

    // Verify Pokédex scrolls on rails inside a single vertical scroll container with zero horizontal overflow
    const mainScroll = page.getByTestId('app-main-container');
    await expect(mainScroll).toHaveCSS('overflow-x', 'hidden');
    await expect(mainScroll).toHaveCSS('overflow-y', 'auto');
    await expect(mainScroll).toHaveCSS('overscroll-behavior-y', 'contain');
    await expect(mainScroll).toHaveCSS('touch-action', 'pan-y');

    // Toolbar height jitter without focused input keeps floating dock and '+' visible on Pokédex
    await page.setViewportSize({ width: 390, height: 680 });
    await expect(floatingDock).toBeVisible();
    await expect(addBtn).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });

    // Verify Pokédex page has zero horizontal overflow and >=16px mobile inputs/selects
    const pokedexLayoutMetrics = await page.evaluate(() => {
      const docEl = document.documentElement;
      const dashboard = document.querySelector('[data-testid="pokedex-dashboard"]') as HTMLElement | null;
      const controls = dashboard
        ? (Array.from(dashboard.querySelectorAll('input, select')) as HTMLElement[])
        : [];
      const minFontSizePx = controls.reduce(
        (min, ctrl) => Math.min(min, parseFloat(getComputedStyle(ctrl).fontSize)),
        Infinity,
      );
      return {
        docOverflow: docEl.scrollWidth - docEl.clientWidth,
        docVerticalOverflow: docEl.scrollHeight - docEl.clientHeight,
        dashboardOverflow: dashboard ? dashboard.scrollWidth - dashboard.clientWidth : 999,
        minFontSizePx,
      };
    });
    expect(pokedexLayoutMetrics.docOverflow).toBeLessThanOrEqual(1);
    expect(pokedexLayoutMetrics.docVerticalOverflow).toBeLessThanOrEqual(1);
    expect(pokedexLayoutMetrics.dashboardOverflow).toBeLessThanOrEqual(1);
    expect(pokedexLayoutMetrics.minFontSizePx).toBeGreaterThanOrEqual(16);

    // Opening mobile keyboard on Pokédex search hides floating dock and '+' button, then restores on close
    await page.getByRole('searchbox', { name: 'Search Pokédex' }).focus();
    await page.setViewportSize({ width: 390, height: 480 });
    await expect(floatingDock).toBeHidden();
    await expect(addBtn).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(floatingDock).toBeVisible();
    await expect(addBtn).toBeVisible();

    const pokedexCards = page.getByTestId('pokedex-cards');
    await expect(pokedexCards).toContainText('Julia Vance');
    await expect(pokedexCards.getByRole('button').first()).toContainText('#1');
    await expect(pokedexCards.getByRole('button').first()).toContainText('Elena');
    await expect(pokedexCards.getByRole('button').first()).toContainText('First Date: 02/04/26');
    await expect(pokedexCards.getByRole('button').first()).toContainText('/ 10');
    await expect(pokedexCards.getByRole('button').nth(1)).toContainText('#2');
    await expect(pokedexCards.getByRole('button').nth(1)).toContainText('Intimacy: 15/10/26');

    // 5b. Dedicated Stats page next to Rizz AI houses moved stats + Money, New Dates, and Intimacy Frequency stats
    await floatingDock.getByRole('button', { name: 'Stats' }).click();
    await expect(page.getByTestId('stats-dashboard')).toBeVisible();
    await expect(page.getByTestId('stats-world-coverage')).toContainText('2/195');
    await expect(page.getByTestId('stats-top-nationalities')).toContainText('Italy');
    await expect(page.getByTestId('stats-top-nationalities')).toContainText('France');
    await expect(page.getByTestId('stats-money-total')).toHaveText('€120');
    await expect(page.getByTestId('stats-new-dates-card')).toContainText('New Dates Momentum');
    await expect(page.getByTestId('stats-intimacy-dates2bed')).toHaveText('50%');
    await expect(page.getByTestId('stats-intimacy-sex')).toHaveText('50%');
    await expect(page.getByTestId('stats-badges-card')).toContainText('Passport Stamped');

    // 6. Settings pins Plan & Billing first (non-collapsible), places collapsible subtitles inside bodies,
    //    provides an interactive top-right auth status button, and switches language
    await page.getByRole('button', { name: 'Account & Settings' }).click();
    await expect(page.getByTestId('settings-page')).toBeVisible();
    await expect(page.getByTestId('settings-page')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    const firstSectionTestId = await page
      .locator('[data-testid="settings-page"] main > section')
      .first()
      .getAttribute('data-testid');
    expect(firstSectionTestId).toBe('plan-billing-section');

    // Collapse & expand Vault section: both subtitle and body hide/reveal together
    const vaultSection = page.getByTestId('settings-vault-section');
    await expect(vaultSection).toBeVisible();
    await expect(vaultSection.getByRole('heading', { name: 'Vault, Encryption & Sync' })).toBeVisible();
    await expect(
      vaultSection.getByTestId('settings-vault-section-body').getByTestId('settings-vault-section-subtitle'),
    ).toBeVisible();
    await expect(vaultSection.getByRole('button', { name: 'Download .json Backup' })).toBeVisible();
    const vaultToggle = page.getByRole('button', { name: 'Toggle Vault, Encryption & Sync section' });
    await expect(vaultToggle).toHaveAttribute('aria-expanded', 'true');
    await vaultToggle.click();
    await expect(vaultToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(vaultSection.getByTestId('settings-vault-section-subtitle')).toHaveCount(0);
    await expect(vaultSection.getByRole('button', { name: 'Download .json Backup' })).toHaveCount(0);
    await vaultToggle.click();
    await expect(vaultToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(vaultSection.getByTestId('settings-vault-section-subtitle')).toBeVisible();
    await expect(vaultSection.getByRole('button', { name: 'Download .json Backup' })).toBeVisible();

    // Interactive top-bar auth status button expands Account & Authentication login flow when signed out
    const accountToggle = page.getByRole('button', { name: 'Toggle Account & Authentication section' });
    await accountToggle.click();
    await expect(page.getByTestId('account-auth-section-body')).toHaveCount(0);
    await expect(page.getByTestId('account-auth-section-subtitle')).toHaveCount(0);
    const headerAuthBtn = page.getByTestId('settings-header-auth-button');
    await expect(headerAuthBtn).toBeVisible();
    await headerAuthBtn.click();
    await expect(page.getByTestId('account-auth-section-body')).toBeVisible();
    await expect(page.getByTestId('account-auth-section-subtitle')).toBeVisible();

    // Switch language to Italian and confirm UI chrome translates while special terms stay untranslated
    await page.getByTestId('language-option-it').click();
    await expect(page.getByRole('heading', { name: 'Impostazioni' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Piano e Fatturazione' })).toBeVisible();
    await page.getByRole('button', { name: 'Torna alla vista precedente' }).click();
    await expect(page.getByTestId('sticky-top-chrome').getByRole('button', { name: 'Importa' })).toBeVisible();
    await expect(page.getByTestId('sticky-top-chrome').getByRole('button', { name: 'Discreet' })).toBeVisible();
    await expect(page.getByTestId('floating-dock').getByRole('button', { name: 'Mappa' })).toBeVisible();
    await expect(page.getByTestId('floating-dock').getByRole('button', { name: 'Pokédex' })).toBeVisible();
    await expect(page.getByTestId('floating-dock').getByRole('button', { name: 'Rizz AI' })).toBeVisible();
    await expect(page.getByTestId('floating-dock').getByRole('button', { name: 'Statistiche' })).toBeVisible();
    await expect(page.getByTestId('sticky-top-chrome').getByRole('button', { name: 'Go Pro' })).toBeVisible();

    // Switch back to English for remaining E2E checks
    await page.getByRole('button', { name: 'Account e Impostazioni' }).click();
    await page.getByTestId('language-option-en').click();
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Hide HUD' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Hide Dock' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Back to previous view' }).click();

    // 7. Zero-free-message Rizz Coach Pro gate (sticky ad banner persists across tabs)
    await page.getByTestId('floating-dock').getByRole('button', { name: 'Rizz AI' }).click();
    await expect(page.getByTestId('sticky-top-chrome').getByTestId('ad-banner-slot')).toBeVisible();
    await expect(page.getByText('Strictly 0 free messages')).toBeVisible();

    // 8. Top-header Import button opens full-page Import screen with starter template & Back return
    await page.getByTestId('sticky-top-chrome').getByRole('button', { name: 'Import' }).click();
    await expect(page.getByTestId('import-page')).toBeVisible();
    await expect(page.getByTestId('import-page')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    await expect(page.getByRole('button', { name: 'Starter Template (.xlsx)' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to previous view' }).click();
    await expect(page.getByTestId('import-page')).toHaveCount(0);
  });

  test('relocates Hong Kong pin to Paris under Lives in and Cannigione under Met in, and occludes back-hemisphere pins on 3D globe', async ({
    page,
  }) => {
    await page.goto('/');

    const mapRegion = page.getByRole('region', { name: 'Datédex Monochrome 3D Map' });
    await expect(mapRegion).toBeVisible();

    // Log contact: Main Roots = Hong Kong, livingCity = Paris, metCity = Cannigione
    await page.getByRole('button', { name: 'Log new connection' }).click();
    await page.getByLabel('Name *').fill('Mei Lin');
    await page.getByLabel(/Main Roots/i).selectOption('HK');

    const livingCityInput = page.getByRole('combobox', { name: 'City Where They Live' });
    await livingCityInput.fill('Par');
    await page.getByTestId('pin-living-city-suggestions').getByRole('option', { name: /^Paris\b/ }).click();

    const metCityInput = page.getByRole('combobox', { name: 'City Where We Met' });
    await metCityInput.fill('Cann');
    await page.getByTestId('pin-met-city-suggestions').getByRole('option', { name: /Cannigione — Sardinia/ }).click();

    await page.getByRole('button', { name: 'Save #1' }).click();
    await expect(page.getByTestId('hud-dates')).toHaveText('1');
    const dismissInterstitial = page.getByRole('button', { name: 'Dismiss sponsored modal' });
    if (await dismissInterstitial.isVisible()) {
      await dismissInterstitial.click();
    }

    const dimensionSelect = page.getByTestId('map-city-dimension');
    const pinLocator = mapRegion.locator('[data-pin-shape="teardrop"]').first();

    // Under All Cities -> Hong Kong (22.3193, 114.1694)
    await expect(pinLocator).toHaveAttribute('data-resolved-city', 'Hong Kong');
    expect(Number(await pinLocator.getAttribute('data-lat'))).toBeCloseTo(22.3193, 3);
    expect(Number(await pinLocator.getAttribute('data-lng'))).toBeCloseTo(114.1694, 3);

    // Under Born in -> still Hong Kong (Main Roots capital fallback)
    await dimensionSelect.selectOption('birthCity');
    await expect(pinLocator).toHaveAttribute('data-resolved-city', 'Hong Kong');
    expect(Number(await pinLocator.getAttribute('data-lat'))).toBeCloseTo(22.3193, 3);
    expect(Number(await pinLocator.getAttribute('data-lng'))).toBeCloseTo(114.1694, 3);

    // Under Lives in -> relocates to Paris (48.8566, 2.3522)
    await dimensionSelect.selectOption('livingCity');
    await expect(pinLocator).toHaveAttribute('data-resolved-city', 'Paris');
    expect(Number(await pinLocator.getAttribute('data-lat'))).toBeCloseTo(48.8566, 3);
    expect(Number(await pinLocator.getAttribute('data-lng'))).toBeCloseTo(2.3522, 3);

    // Under Met in -> relocates to Cannigione (41.1086, 9.4397)
    await dimensionSelect.selectOption('metCity');
    await expect(pinLocator).toHaveAttribute('data-resolved-city', 'Cannigione');
    expect(Number(await pinLocator.getAttribute('data-lat'))).toBeCloseTo(41.1086, 3);
    expect(Number(await pinLocator.getAttribute('data-lng'))).toBeCloseTo(9.4397, 3);

    // When live 3D Mapbox globe is active (default center 20,0), Hong Kong (22.3, 114.2) is on the
    // back hemisphere (dot < 0) and must be occluded (opacity: 0, visibility: hidden) rather than flickering through
    await page.getByTestId('map-city-filter-clear').click();
    const hasMapboxCanvas = await page.getByTestId('mapbox-canvas').isVisible().catch(() => false);
    if (hasMapboxCanvas) {
      await expect(pinLocator).toHaveAttribute('data-globe-occluded', 'true');
      await expect(pinLocator).toHaveCSS('opacity', '0');
      await expect(pinLocator).toHaveCSS('visibility', 'hidden');
    }
  });

  test('keeps bottom dock, + button, and map filters aligned across browser page zoom levels (85%, 100%, 115%)', async ({
    page,
  }) => {
    await page.goto('/');

    const mapRegion = page.getByRole('region', { name: 'Datédex Monochrome 3D Map' });
    await expect(mapRegion).toBeVisible();

    const filterBar = page.getByTestId('map-city-filter');
    const dock = page.getByTestId('floating-dock');
    const addBtn = page.getByTestId('floating-add-button');

    for (const zoomPercent of [85, 100, 115]) {
      await page.evaluate((pct) => {
        document.documentElement.style.zoom = `${pct}%`;
        window.dispatchEvent(new Event('resize'));
      }, zoomPercent);
      await page.waitForTimeout(150);

      await expect(filterBar).toBeVisible();
      await expect(dock).toBeVisible();
      await expect(addBtn).toBeVisible();
      await expect(dock).toHaveAttribute('data-keyboard-hidden', 'false');
      await expect(addBtn).toHaveAttribute('data-keyboard-hidden', 'false');

      const layout = await page.evaluate(() => {
        const filterRect = document
          .querySelector('[data-testid="map-city-filter"]')
          ?.getBoundingClientRect();
        const dockRect = document
          .querySelector('[data-testid="floating-dock"]')
          ?.getBoundingClientRect();
        const addRect = document
          .querySelector('[data-testid="floating-add-button"]')
          ?.getBoundingClientRect();
        return {
          vw: document.documentElement.clientWidth,
          vh: document.documentElement.clientHeight,
          filterRect: filterRect
            ? {
                left: filterRect.left,
                right: filterRect.right,
                width: filterRect.width,
              }
            : null,
          dockRect: dockRect
            ? {
                top: dockRect.top,
                bottom: dockRect.bottom,
                left: dockRect.left,
                right: dockRect.right,
              }
            : null,
          addRect: addRect
            ? {
                top: addRect.top,
                bottom: addRect.bottom,
                left: addRect.left,
                right: addRect.right,
              }
            : null,
        };
      });

      expect(layout.filterRect).not.toBeNull();
      expect(layout.dockRect).not.toBeNull();
      expect(layout.addRect).not.toBeNull();

      // Filter pill fits within viewport without horizontal overflow/clipping
      expect(layout.filterRect!.left).toBeGreaterThanOrEqual(0);
      expect(layout.filterRect!.right).toBeLessThanOrEqual(layout.vw + 2);

      // Dock fits within viewport width and sits cleanly above bottom edge
      expect(layout.dockRect!.left).toBeGreaterThanOrEqual(0);
      expect(layout.dockRect!.right).toBeLessThanOrEqual(layout.vw + 2);

      // Floating + button stays strictly above the floating dock with zero vertical overlap
      expect(layout.addRect!.bottom).toBeLessThanOrEqual(layout.dockRect!.top + 1);
    }

    // Restore 100% zoom cleanly
    await page.evaluate(() => {
      document.documentElement.style.zoom = '100%';
    });
  });

  test('supports <=2s (2000ms) long-press on empty map to pre-fill New Connection cities and <=2s long-press on an existing pin to drag and persist its new position', async ({
    page,
  }) => {
    await page.goto('/');

    const mapRegion = page.getByRole('region', { name: 'Datédex Monochrome 3D Map' });
    await expect(mapRegion).toBeVisible();

    const canvas = page
      .getByTestId('mapbox-canvas')
      .or(page.getByTestId('mapbox-missing-token-fallback'));
    await expect(canvas).toBeVisible();

    const canvasBox = await canvas.boundingBox();
    expect(canvasBox).not.toBeNull();
    const holdX = Math.round(canvasBox!.x + canvasBox!.width * 0.52);
    const holdY = Math.round(canvasBox!.y + canvasBox!.height * 0.42);

    // 1. Short hold (< 2s) on empty map must NOT open New Connection modal
    await page.mouse.move(holdX, holdY);
    await page.mouse.down();
    await page.waitForTimeout(900);
    await page.mouse.up();
    await expect(page.getByRole('heading', { name: 'New Connection' })).toHaveCount(0);

    // 2. Long-press (2s / 2000ms) on empty map opens New Connection modal with cities pre-populated from held position
    await page.mouse.move(holdX, holdY);
    await page.mouse.down();
    await page.waitForTimeout(2150);
    await page.mouse.up();

    await expect(page.getByRole('heading', { name: 'New Connection' })).toBeVisible();
    const birthCityVal = await page.getByRole('combobox', { name: 'City Where They Were Born' }).inputValue();
    const livingCityVal = await page.getByRole('combobox', { name: 'City Where They Live' }).inputValue();
    const metCityVal = await page.getByRole('combobox', { name: 'City Where We Met' }).inputValue();
    expect(birthCityVal.trim().length).toBeGreaterThan(0);
    expect(livingCityVal).toBe(birthCityVal);
    expect(metCityVal).toBe(birthCityVal);

    // Save this connection pinned at the held location (front hemisphere, visible on globe)
    await page.getByLabel('Name *').fill('Camille Laurent');
    await page.getByRole('button', { name: 'Save #1' }).click();
    await expect(page.getByTestId('hud-dates')).toHaveText('1');
    const dismissInterstitial = page.getByRole('button', { name: 'Dismiss sponsored modal' });
    if (await dismissInterstitial.isVisible()) {
      await dismissInterstitial.click();
    }

    // 3. Long-press (2s / 2000ms) on the existing pin enters reposition mode, drags to a new position, and persists across reload
    const pinLocator = mapRegion.locator('[data-pin-shape="teardrop"]').first();
    await expect(pinLocator).toBeVisible();
    const initialLat = Number(await pinLocator.getAttribute('data-lat'));
    const initialLng = Number(await pinLocator.getAttribute('data-lng'));

    const pinBox = await pinLocator.boundingBox();
    expect(pinBox).not.toBeNull();
    const pinCenterX = pinBox!.x + pinBox!.width / 2;
    const pinCenterY = pinBox!.y + pinBox!.height / 2;
    const dragTargetX = Math.max(
      canvasBox!.x + 48,
      Math.min(canvasBox!.x + canvasBox!.width - 48, pinCenterX - 65),
    );
    const dragTargetY = Math.max(
      canvasBox!.y + 160,
      Math.min(canvasBox!.y + canvasBox!.height - 200, pinCenterY + 55),
    );

    await page.mouse.move(pinCenterX, pinCenterY);
    await page.mouse.down();
    await page.waitForTimeout(2150);

    // Active repositioning visual feedback & banner appear
    await expect(page.getByTestId('map-reposition-banner')).toBeVisible();
    await expect(pinLocator).toHaveAttribute('data-repositioning', 'true');

    // Drag to new position and release to persist
    await page.mouse.move(dragTargetX, dragTargetY, { steps: 6 });
    await page.mouse.up();

    await expect(page.getByTestId('map-reposition-banner')).toHaveCount(0);
    await expect
      .poll(async () => {
        const nextLat = Number(await pinLocator.getAttribute('data-lat'));
        const nextLng = Number(await pinLocator.getAttribute('data-lng'));
        return Math.hypot(nextLat - initialLat, nextLng - initialLng);
      })
      .toBeGreaterThan(0.5);

    const movedLat = Number(await pinLocator.getAttribute('data-lat'));
    const movedLng = Number(await pinLocator.getAttribute('data-lng'));

    // Reload and confirm new position persisted in IndexedDB
    await page.reload();
    const reloadedPin = mapRegion.locator('[data-pin-shape="teardrop"]').first();
    await expect(reloadedPin).toBeVisible();
    expect(Number(await reloadedPin.getAttribute('data-lat'))).toBeCloseTo(movedLat, 2);
    expect(Number(await reloadedPin.getAttribute('data-lng'))).toBeCloseTo(movedLng, 2);
  });
});
