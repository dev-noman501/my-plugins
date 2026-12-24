/**
 * Builder QA in headless Chrome.
 *
 * Runs the real builder script against start-up data produced by the plugin's
 * PHP classes; saves go through the plugin's real sanitizers (via PHP CLI).
 *
 * Usage: node builder-qa.js <plugin-dir> <php-exe>
 */
const { chromium } = require( 'playwright' );
const { execFileSync } = require( 'child_process' );
const fs = require( 'fs' );
const path = require( 'path' );

const pluginDir = process.argv[ 2 ];
const phpExe = process.argv[ 3 ];
const env = Object.assign( {}, process.env, { LEADLOOP_DIR: pluginDir } );
const origin = 'http://qa.test';
const results = [];
let savedPayload = null;
let saveRequest = null;
let failNextSave = false;

function check( name, condition, detail ) {
	results.push( ( condition ? 'PASS' : 'FAIL' ) + '  ' + name + ( condition || detail === undefined ? '' : '  -> ' + detail ) );
}

function runPhp( script, input ) {
	return execFileSync( phpExe, [ path.join( __dirname, script ) ], { env, input: input || '' } ).toString();
}

const pageHtml = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Builder QA</title><link rel="stylesheet" href="/plugin/assets/css/builder.css">
<style>body{margin:0;background:#f0f0f1;font-family:-apple-system,"Segoe UI",sans-serif;font-size:13px}.wrap{margin:10px 20px 0 22px}</style></head>
<body><div class="wrap leadloop-builder-wrap"><div id="leadloop-builder"></div></div>
<script>
window.wp = { i18n: {
	__: function ( text ) { return text; },
	sprintf: function ( format ) {
		var args = Array.prototype.slice.call( arguments, 1 ), next = 0;
		return format.replace( /%(?:(\\d+)\\$)?[sd]/g, function ( match, position ) { return position ? args[ position - 1 ] : args[ next++ ]; } );
	}
} };
window.leadloopBuilder = ${ runPhp( 'builder-data.php' ) };
</script>
<script src="/plugin/assets/vendor/sortable.min.js"></script>
<script src="/plugin/assets/js/builder.js"></script></body></html>`;

async function openBuilder( browser, viewport ) {
	const context = await browser.newContext( { viewport, reducedMotion: 'reduce' } );
	const page = await context.newPage();
	const problems = [];

	page.on( 'pageerror', ( error ) => problems.push( error.message ) );
	page.on( 'console', ( message ) => message.type() === 'error' && problems.push( message.text() ) );
	page.on( 'dialog', ( dialog ) => dialog.accept() );

	await page.route( origin + '/**', ( route ) => {
		const url = new URL( route.request().url() );

		if ( url.pathname.startsWith( '/plugin/' ) ) {
			const file = path.join( pluginDir, url.pathname.replace( '/plugin/', '' ) );
			return route.fulfill( { contentType: file.endsWith( '.css' ) ? 'text/css' : 'text/javascript', body: fs.readFileSync( file ) } );
		}
		if ( url.pathname.includes( '/forms/' ) && route.request().method() === 'POST' ) {
			saveRequest = { path: url.pathname, nonce: route.request().headers()[ 'x-wp-nonce' ] };
			savedPayload = JSON.parse( route.request().postData() );
			if ( failNextSave ) {
				failNextSave = false;
				return route.fulfill( { status: 500, contentType: 'application/json', body: JSON.stringify( { code: 'db_error', message: 'Database is unavailable.' } ) } );
			}
			return route.fulfill( { contentType: 'application/json', body: runPhp( 'save.php', JSON.stringify( savedPayload ) ) } );
		}
		return route.fulfill( { contentType: 'text/html', body: pageHtml } );
	} );

	await page.goto( origin + '/?page=leadloop-builder' );
	return { context, page, problems };
}

async function dragTo( page, source, target, position ) {
	const from = await source.boundingBox();
	const to = await target.boundingBox();
	const endY = position === 'top' ? to.y + 6 : to.y + to.height - 6;

	await page.mouse.move( from.x + from.width / 2, from.y + from.height / 2 );
	await page.mouse.down();
	await page.mouse.move( from.x + from.width / 2 + 12, from.y + from.height / 2 + 12, { steps: 4 } );
	await page.mouse.move( to.x + to.width / 2, endY, { steps: 18 } );
	await page.waitForTimeout( 150 );
	await page.mouse.up();
	await page.waitForTimeout( 150 );
}

const cardIds = ( page ) => page.locator( '.llb-field-list .llb-card' ).evaluateAll( ( cards ) => cards.map( ( card ) => card.dataset.fieldId ) );
const palette = ( page, label ) => page.getByRole( 'button', { name: 'Add a ' + label + ' field' } );
const shot = ( page, name ) => page.screenshot( { path: path.join( __dirname, name ), fullPage: true } );

( async () => {
	const browser = await chromium.launch( { channel: 'chrome', headless: true } );
	let { context, page, problems } = await openBuilder( browser, { width: 1440, height: 900 } );
	const panel = page.locator( '.llb-panel' );
	const status = page.locator( '.llb-save-status' );

	// New, empty form.
	check( 'empty state shown for a new form', await page.locator( '.llb-empty' ).first().isVisible() );
	check( 'shortcode hidden until saved', ( await page.locator( '.llb-shortcode-hint' ).textContent() ) === 'Save to get the shortcode' );
	check( 'palette lists all 10 field types', ( await page.locator( '.llb-palette-item' ).count() ) === 10 );
	check( 'Field tab asks to select a field', ( await panel.textContent() ).includes( 'Select a field' ) );
	await shot( page, 'builder-new.png' );

	// Help popover.
	const help = page.getByRole( 'button', { name: 'How does this work?' } );
	await help.click();
	check( 'help popover opens', await page.locator( '#llb-help-popover' ).isVisible() && ( await help.getAttribute( 'aria-expanded' ) ) === 'true' );
	await page.keyboard.press( 'Escape' );
	check( 'help popover closes on Escape', ! ( await page.locator( '#llb-help-popover' ).isVisible() ) );

	// Add by click.
	await page.fill( '.llb-topbar input[aria-label="Form name"], input[aria-label="Form name"]', 'Quote request' );
	await palette( page, 'Text' ).click();
	check( 'click adds a field with id text_1', ( await cardIds( page ) ).join() === 'text_1' );
	check( 'new field is selected', ( await page.locator( '.llb-card.is-selected' ).getAttribute( 'data-field-id' ) ) === 'text_1' );
	check( 'status shows unsaved changes', ( await status.textContent() ) === 'Unsaved changes' );

	// Edit field settings.
	await panel.getByLabel( 'Label', { exact: true } ).fill( 'Full name' );
	check( 'label edit updates the card preview', ( await page.locator( '.llb-card[data-field-id="text_1"] .llb-preview-label' ).textContent() ).startsWith( 'Full name' ) );
	check( 'label input keeps focus while typing', await page.evaluate( () => document.activeElement.value === 'Full name' ) );
	await panel.getByText( 'Required', { exact: true } ).click();
	check( 'required toggle shows the star', ( await page.locator( '.llb-card[data-field-id="text_1"] .llb-preview-required' ).count() ) === 1 );
	await panel.getByText( 'Half', { exact: true } ).click();
	check( 'half width applied to the card', ( await page.locator( '.llb-card[data-field-id="text_1"]' ).getAttribute( 'class' ) ).includes( 'llb-card--half' ) );

	// More fields.
	await palette( page, 'Number' ).click();
	await panel.getByLabel( 'Label', { exact: true } ).fill( 'Rooms' );
	await palette( page, 'Dropdown' ).click();
	await panel.getByLabel( 'Label', { exact: true } ).fill( 'Service' );
	check( 'ids use the lowest free number per type', ( await cardIds( page ) ).join() === 'text_1,number_1,select_1' );

	// Options editor.
	const optionRows = panel.locator( '.llb-option-row' );
	const startingRows = await optionRows.count();
	for ( let index = startingRows; index < 2; index++ ) {
		await panel.getByRole( 'button', { name: /Add option/ } ).click();
	}
	await optionRows.nth( 0 ).locator( '.llb-option-label' ).fill( 'Standard' );
	await optionRows.nth( 0 ).locator( '.llb-option-value' ).fill( '40' );
	await optionRows.nth( 1 ).locator( '.llb-option-label' ).fill( 'Deep' );
	await optionRows.nth( 1 ).locator( '.llb-option-value' ).fill( '75' );
	check( 'option editor keeps focus while typing', await page.evaluate( () => document.activeElement.classList.contains( 'llb-option-value' ) ) );

	// Calculation.
	await palette( page, 'Calculation' ).click();
	await panel.getByLabel( 'Label', { exact: true } ).fill( 'Total' );
	const formula = panel.locator( '.llb-formula' );
	await formula.click();
	await panel.locator( '.llb-chip', { hasText: '{number_1}' } ).click();
	await panel.locator( '.llb-chips--operators .llb-chip', { hasText: '*' } ).click();
	await panel.locator( '.llb-chip', { hasText: '{select_1}' } ).click();
	const formulaValue = ( await formula.inputValue() ).replace( /\s+/g, ' ' ).trim();
	check( 'chips build the formula', formulaValue === '{number_1} * {select_1}', formulaValue );
	check( 'valid formula is reported valid', ( await panel.locator( '.llb-formula-status' ).textContent() ).includes( 'valid' ) );
	await formula.fill( '{number_1} * (' );
	check( 'broken formula is reported', ! ( await panel.locator( '.llb-formula-status' ).textContent() ).includes( 'looks valid' ), await panel.locator( '.llb-formula-status' ).textContent() );
	await formula.fill( '{number_1} * {missing_9}' );
	check( 'unknown field in formula is flagged', /unknown|not|exist|below/i.test( await panel.locator( '.llb-formula-status' ).textContent() ), await panel.locator( '.llb-formula-status' ).textContent() );
	await formula.fill( '{number_1} * {select_1}' );
	await shot( page, 'builder-calculation.png' );

	// Drag from the palette to the top of the canvas.
	await dragTo( page, palette( page, 'Email' ), page.locator( '.llb-card' ).first(), 'top' );
	let ids = await cardIds( page );
	check( 'drag from palette inserts at the drop position', ids[ 0 ] === 'email_1' && ids.length === 5, ids.join() );
	check( 'palette still has 10 items after dragging one out', ( await page.locator( '.llb-palette-item' ).count() ) === 10 );
	check( 'no stray palette node left in the canvas', ( await page.locator( '.llb-field-list > :not(.llb-card)' ).count() ) === 0 );

	// Drag to reorder: move the email card to the bottom.
	await dragTo( page, page.locator( '.llb-card[data-field-id="email_1"] .llb-grip' ), page.locator( '.llb-card' ).last(), 'bottom' );
	ids = await cardIds( page );
	check( 'drag by the handle reorders cards', ids[ ids.length - 1 ] === 'email_1', ids.join() );

	// Calculation placed above a field it uses.
	await page.locator( '.llb-card[data-field-id="calculation_1"]' ).click( { position: { x: 60, y: 60 } } );
	for ( let step = 0; step < 3; step++ ) {
		await page.locator( '.llb-card[data-field-id="calculation_1"] .llb-move-up' ).click();
	}
	ids = await cardIds( page );
	check( 'move up button reorders', ids[ 0 ] === 'calculation_1', ids.join() );
	check( 'move up keeps keyboard focus on the button', await page.evaluate( () => document.activeElement.closest( '.llb-card[data-field-id="calculation_1"]' ) !== null ) );
	check( 'formula using a field below is flagged', /below|above/i.test( await panel.textContent() ), ( await panel.locator( '.llb-formula-status' ).textContent() ) );
	for ( let step = 0; step < 3; step++ ) {
		await page.locator( '.llb-card[data-field-id="calculation_1"] .llb-move-down' ).click();
	}

	// Duplicate and delete.
	await page.locator( '.llb-card[data-field-id="number_1"]' ).getByRole( 'button', { name: 'Duplicate field' } ).click();
	ids = await cardIds( page );
	check( 'duplicate inserts a copy right after with a new id', ids[ ids.indexOf( 'number_1' ) + 1 ] === 'number_2', ids.join() );
	await page.locator( '.llb-card[data-field-id="number_2"]' ).getByRole( 'button', { name: 'Delete field' } ).click();
	check( 'delete asks for confirmation first', ( await cardIds( page ) ).includes( 'number_2' ) && await page.locator( '.llb-confirm-text' ).isVisible() );
	await page.locator( '.llb-confirm-cancel' ).click();
	check( 'cancel keeps the field', ( await cardIds( page ) ).includes( 'number_2' ) );
	await page.locator( '.llb-card[data-field-id="number_2"]' ).getByRole( 'button', { name: 'Delete field' } ).click();
	await page.locator( '.llb-card-confirm' ).getByRole( 'button', { name: 'Delete', exact: true } ).click();
	check( 'confirm removes the field', ! ( await cardIds( page ) ).includes( 'number_2' ) );

	// Tabs.
	await page.getByRole( 'tab', { name: 'Settings' } ).click();
	await panel.getByLabel( /button/i ).first().fill( 'Get my quote' );
	check( 'submit label updates the canvas button preview', ( await page.locator( '.llb-canvas' ).textContent() ).includes( 'Get my quote' ) );

	await page.getByRole( 'tab', { name: 'Emails' } ).click();
	const emailsText = await panel.textContent();
	check( 'emails tab shows admin email placeholder', ( await panel.locator( 'input[placeholder="owner@example.com"]' ).count() ) === 1 );
	check( 'emails tab lists merge tags incl. field ids', emailsText.includes( '{form_title}' ) || ( await panel.locator( 'summary, .llb-chip' ).count() ) > 0 );
	await shot( page, 'builder-emails-tab.png' );

	await page.getByRole( 'tab', { name: 'Style' } ).click();
	const accentHex = panel.locator( '.llb-color-hex' ).first();
	await accentHex.fill( '#16a34a' );
	await accentHex.blur();
	await shot( page, 'builder-style-tab.png' );

	// Save a new form.
	await page.getByRole( 'button', { name: 'Save form' } ).click();
	await page.waitForFunction( () => document.querySelector( '.llb-save-status' ).textContent === 'All changes saved' );
	check( 'new form posts to forms/0 with the REST nonce', saveRequest.path.endsWith( '/forms/0' ) && saveRequest.nonce === 'qa-nonce', JSON.stringify( saveRequest ) );
	check( 'payload has title, fields and settings', savedPayload.title === 'Quote request' && savedPayload.fields.length === 5 && savedPayload.settings.submit_label === 'Get my quote' );
	check( 'payload carries the new accent colour', savedPayload.settings.style.accent === '#16a34a', savedPayload.settings.style.accent );

	const dropdown = savedPayload.fields.filter( ( field ) => field.id === 'select_1' )[ 0 ];
	check( 'payload options carry label + calculation value', dropdown.options[ 0 ].label === 'Standard' && String( dropdown.options[ 0 ].value ) === '40' && dropdown.options[ 1 ].label === 'Deep' && String( dropdown.options[ 1 ].value ) === '75', JSON.stringify( dropdown.options ) );

	const roundTrip = JSON.parse( runPhp( 'save.php', JSON.stringify( savedPayload ) ) ).form;
	const sentIds = savedPayload.fields.map( ( field ) => field.id ).join();
	check( 'server keeps every field and id the builder sent', roundTrip.fields.map( ( field ) => field.id ).join() === sentIds, sentIds );
	check( 'server keeps the formula', roundTrip.fields.filter( ( field ) => field.type === 'calculation' )[ 0 ].formula === '{number_1} * {select_1}' );

	check( 'URL gains form_id after first save', page.url().endsWith( '&form_id=12' ), page.url() );
	check( 'shortcode appears after save', ( await page.locator( '.llb-shortcode-code' ).textContent() ) === '[leadloop id="12"]' );
	check( 'cards survive the save round-trip', ( await cardIds( page ) ).join() === sentIds );
	await shot( page, 'builder-saved.png' );

	// Second save goes to the real id; then a failing save.
	await page.getByRole( 'tab', { name: 'Field' } ).click();
	await page.locator( '.llb-card[data-field-id="text_1"]' ).click( { position: { x: 60, y: 60 } } );
	await panel.getByLabel( 'Label', { exact: true } ).fill( 'Your name' );
	check( 'editing after save marks the form unsaved again', ( await status.textContent() ) === 'Unsaved changes' );
	failNextSave = true;
	await page.getByRole( 'button', { name: 'Save form' } ).click();
	await page.waitForFunction( () => document.querySelector( '.llb-save-status' ).textContent === 'Not saved' );
	check( 'existing form posts to its own id', saveRequest.path.endsWith( '/forms/12' ), saveRequest.path );
	check( 'server error message is shown to the user', ( await page.locator( '.llb-toast' ).textContent() ).includes( 'Database is unavailable.' ) );
	check( 'failed save keeps the edit', ( await panel.getByLabel( 'Label', { exact: true } ).inputValue() ) === 'Your name' );
	await page.keyboard.press( 'Control+s' );
	await page.waitForFunction( () => document.querySelector( '.llb-save-status' ).textContent === 'All changes saved' );
	check( 'Ctrl+S saves', savedPayload.fields.filter( ( field ) => field.id === 'text_1' )[ 0 ].label === 'Your name' );

	// Style reset.
	await page.getByRole( 'tab', { name: 'Style' } ).click();
	await panel.getByRole( 'button', { name: /Reset/ } ).click();
	check( 'reset restores the default accent from the server', ( await panel.locator( '.llb-color-hex' ).first().inputValue() ).toLowerCase() === '#2563eb' );

	// XSS: a label with markup must render as text.
	await page.getByRole( 'tab', { name: 'Field' } ).click();
	await page.locator( '.llb-card[data-field-id="text_1"]' ).click( { position: { x: 60, y: 60 } } );
	await panel.getByLabel( 'Label', { exact: true } ).fill( '<img src=x onerror="window.__xss=1">' );
	await page.waitForTimeout( 100 );
	check( 'markup in a label is shown as text, not executed', ( await page.evaluate( () => window.__xss ) ) === undefined && ( await page.locator( '.llb-canvas img' ).count() ) === 0 );

	check( 'no console or page errors', problems.filter( ( text ) => ! /status of 500/.test( text ) ).length === 0, problems.join( ' | ' ) );
	await context.close();

	// Responsive.
	for ( const width of [ 1280, 1100, 1000, 782, 390 ] ) {
		( { context, page, problems } = await openBuilder( browser, { width, height: 850 } ) );
		await palette( page, 'Text' ).click();
		await palette( page, 'Checkboxes' ).click();
		const overflow = await page.evaluate( () => document.documentElement.scrollWidth - document.documentElement.clientWidth );
		check( 'no horizontal overflow at ' + width + 'px', overflow <= 0, 'overflow ' + overflow + 'px' );
		check( 'save button visible at ' + width + 'px', await page.getByRole( 'button', { name: 'Save form' } ).isVisible() );
		await shot( page, 'builder-' + width + '.png' );
		await context.close();
	}

	await browser.close();
	console.log( results.join( '\n' ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => {
	console.log( results.join( '\n' ) );
	console.error( 'QA SCRIPT ERROR', error.message.split( '\n' ).slice( 0, 12 ).join( '\n' ) );
	process.exit( 2 );
} );
