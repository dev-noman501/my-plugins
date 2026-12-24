/**
 * End-to-end QA on the real site: build a form in wp-admin, place it on a page,
 * submit it as a logged-out visitor, then check emails and the submissions screens.
 *
 * Usage: WP_PASS=... node e2e.js
 */
const path = require( 'path' );
const { SITE, launch, login } = require( './lib' );

const MAILPIT = process.env.MAILPIT_API;
const results = [];
const stamp = Date.now();
const visitorEmail = 'visitor' + stamp + '@example.com';

function check( name, condition, detail ) {
	results.push( ( condition ? 'PASS' : 'FAIL' ) + '  ' + name + ( condition || detail === undefined ? '' : '  -> ' + detail ) );
}

const shot = ( page, name ) => page.screenshot( { path: path.join( __dirname, name ), fullPage: true } );
const phpNoise = async ( page ) => /(<b>(Warning|Notice|Deprecated|Fatal error)<\/b>|There has been a critical error)/.test( await page.content() );
const palette = ( page, label ) => page.getByRole( 'button', { name: 'Add a ' + label + ' field' } );

async function addField( page, typeLabel, label ) {
	await palette( page, typeLabel ).click();
	await page.locator( '.llb-panel' ).getByLabel( 'Label', { exact: true } ).fill( label );
}

( async () => {
	const { browser, context, page, problems } = await launch( { width: 1440, height: 900 } );
	const panel = page.locator( '.llb-panel' );

	await login( page );

	// Forms list.
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop', { waitUntil: 'load' } );
	check( 'forms page loads without PHP errors', ! ( await phpNoise( page ) ) && await page.locator( '.leadloop-admin h1' ).isVisible() );
	check( 'menu has All Forms, Add New, Submissions', ( await page.locator( '#toplevel_page_leadloop .wp-submenu a' ).allInnerTexts() ).join( '|' ).includes( 'All Forms|Add New|Submissions' ), ( await page.locator( '#toplevel_page_leadloop .wp-submenu a' ).allInnerTexts() ).join( '|' ) );
	const formsBefore = await page.locator( '.leadloop-table tbody tr' ).count();
	await page.locator( '.leadloop-help__toggle' ).click();
	check( 'help popover opens on the forms page', await page.locator( '.leadloop-help__popover' ).isVisible() );
	await page.keyboard.press( 'Escape' );
	check( 'help popover closes on Escape', ! ( await page.locator( '.leadloop-help__popover' ).isVisible() ) );
	await shot( page, 'e2e-forms-before.png' );

	// Builder inside real wp-admin.
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop-builder', { waitUntil: 'load' } );
	check( 'builder renders inside wp-admin', await page.locator( '#leadloop-builder .llb-palette-item' ).count() === 10 && ! ( await phpNoise( page ) ) );
	await page.locator( 'input[aria-label="Form name"]' ).fill( 'QA quote form ' + stamp );
	await addField( page, 'Text', 'Full name' );
	await panel.getByText( 'Required', { exact: true } ).click();
	await panel.getByText( 'Half', { exact: true } ).click();
	await addField( page, 'Email', 'Email' );
	await panel.getByText( 'Required', { exact: true } ).click();
	await panel.getByText( 'Half', { exact: true } ).click();
	await addField( page, 'Number', 'Rooms' );
	await addField( page, 'Dropdown', 'Service' );
	const optionRows = panel.locator( '.llb-option-row' );
	await optionRows.nth( 0 ).locator( '.llb-option-label' ).fill( 'Standard clean' );
	await optionRows.nth( 0 ).locator( '.llb-option-value' ).fill( '40' );
	await optionRows.nth( 1 ).locator( '.llb-option-label' ).fill( 'Deep clean' );
	await optionRows.nth( 1 ).locator( '.llb-option-value' ).fill( '75' );
	await addField( page, 'Calculation', 'Estimated total' );
	await panel.locator( '.llb-formula' ).fill( '{number_1} * {select_1}' );
	await panel.getByLabel( 'Prefix', { exact: true } ).fill( '$' );
	await addField( page, 'Paragraph', 'Notes' );

	await page.getByRole( 'tab', { name: 'Emails' } ).click();
	await panel.getByText( 'Send a confirmation email to the visitor', { exact: true } ).click();
	await shot( page, 'e2e-builder-emails.png' );
	const replySelect = panel.locator( 'select' ).first();
	const replyOptions = await replySelect.locator( 'option' ).allInnerTexts();
	check( 'auto-reply offers the form email field', replyOptions.join( '|' ).includes( 'Email' ), replyOptions.join( '|' ) );
	if ( ( await replySelect.inputValue() ) === '' ) {
		await replySelect.selectOption( 'email_1' );
	}

	const topbar = await page.locator( '.llb-topbar, #leadloop-builder > :first-child' ).first().boundingBox();
	const adminBar = await page.locator( '#wpadminbar' ).boundingBox();
	check( 'builder top bar sits below the wp admin bar', topbar.y >= adminBar.height - 1, 'top bar y=' + topbar.y );
	const overflow = await page.evaluate( () => document.documentElement.scrollWidth - document.documentElement.clientWidth );
	check( 'builder has no horizontal overflow in wp-admin', overflow <= 0, overflow + 'px' );
	await shot( page, 'e2e-builder.png' );

	await page.getByRole( 'button', { name: 'Save form' } ).click();
	await page.waitForFunction( () => /saved/i.test( document.querySelector( '.llb-save-status' ).textContent ) || /Not saved/.test( document.querySelector( '.llb-save-status' ).textContent ), null, { timeout: 20000 } );
	check( 'form saves through the real REST API', ( await page.locator( '.llb-save-status' ).textContent() ) === 'All changes saved', await page.locator( '.llb-toast' ).textContent() );
	const formId = Number( new URL( page.url() ).searchParams.get( 'form_id' ) );
	check( 'URL carries the new form id', formId > 0, page.url() );
	const shortcode = await page.locator( '.llb-shortcode-code' ).textContent();
	check( 'shortcode shown', shortcode === '[leadloop id="' + formId + '"]', shortcode );

	// Reload: the saved form comes back intact.
	await page.reload( { waitUntil: 'load' } );
	const reloadedIds = await page.locator( '.llb-field-list .llb-card' ).evaluateAll( ( cards ) => cards.map( ( card ) => card.dataset.fieldId ).join() );
	check( 'reload restores all fields in order', reloadedIds === 'text_1,email_1,number_1,select_1,calculation_1,textarea_1', reloadedIds );
	check( 'reload restores the title', ( await page.locator( 'input[aria-label="Form name"]' ).inputValue() ) === 'QA quote form ' + stamp );
	check( 'no unsaved warning after a clean reload', ( await page.locator( '.llb-save-status' ).textContent() ) === '' );

	// Put the shortcode on a published page.
	const restNonce = await page.evaluate( () => window.leadloopBuilder.nonce );
	const created = await page.evaluate( async ( args ) => {
		const response = await fetch( '/wp-json/wp/v2/pages', {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': args.nonce },
			body: JSON.stringify( { title: 'LeadLoop QA page', status: 'publish', content: '<!-- wp:shortcode -->' + args.shortcode + '<!-- /wp:shortcode -->' } ),
		} );
		const body = await response.json();
		return { status: response.status, id: body.id, link: body.link };
	}, { nonce: restNonce, shortcode } );
	check( 'test page created', created.status === 201, JSON.stringify( created ) );

	// Visitor (logged out, separate browser context).
	const visitorContext = await browser.newContext( { viewport: { width: 1280, height: 900 } } );
	const visitor = await visitorContext.newPage();
	const visitorProblems = [];
	visitor.on( 'pageerror', ( error ) => visitorProblems.push( error.message ) );
	visitor.on( 'console', ( message ) => message.type() === 'error' && visitorProblems.push( message.text() ) );

	await visitor.goto( created.link, { waitUntil: 'load' } );
	check( 'form renders on the page for a logged-out visitor', ( await visitor.locator( '.leadloop-form .leadloop-field' ).count() ) === 6 && ! ( await phpNoise( visitor ) ) );
	check( 'front-end CSS and JS are loaded', await visitor.evaluate( () => !! window.leadloopFrontend && getComputedStyle( document.querySelector( '.leadloop-fields' ) ).display === 'grid' ) );

	await visitor.click( '.leadloop-submit' );
	await visitor.waitForSelector( '.leadloop-message.is-error' );
	check( 'real server returns required errors', ( await visitor.locator( '[data-field-id="text_1"] .leadloop-error' ).textContent() ) === 'This field is required.' );

	await visitor.fill( '[name="text_1"]', 'QA Visitor' );
	await visitor.fill( '[name="email_1"]', visitorEmail );
	await visitor.fill( '[name="number_1"]', '3' );
	await visitor.selectOption( '[name="select_1"]', 'Deep clean' );
	await visitor.fill( '[name="textarea_1"]', 'Line one\nLine two <b>bold</b>' );
	check( 'live total on the real page', ( await visitor.locator( '.leadloop-calculation' ).textContent() ) === '$225.00', await visitor.locator( '.leadloop-calculation' ).textContent() );
	await shot( visitor, 'e2e-frontend-filled.png' );
	await visitor.click( '.leadloop-submit' );
	await visitor.waitForSelector( '.leadloop-message.is-success', { timeout: 30000 } );
	check( 'visitor sees the success message', ( await visitor.locator( '.leadloop-message' ).textContent() ).includes( 'Thank you' ) );
	await shot( visitor, 'e2e-frontend-success.png' );
	check( 'no console or page errors for the visitor', visitorProblems.filter( ( text ) => ! /status of 422/.test( text ) ).length === 0, visitorProblems.join( ' | ' ) );

	// Bot checks straight against the API.
	const api = await visitor.evaluate( async ( id ) => {
		const post = ( body ) => fetch( '/wp-json/leadloop/v1/submit/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( body ) } ).then( ( response ) => response.status );
		const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
		return {
			noNonce: await post( { fields: { text_1: 'Bot', email_1: 'bot@example.com' } } ),
			honeypot: await post( { nonce: token, website: 'http://spam.example', fields: { text_1: 'Honeypot Bot', email_1: 'bot@example.com' } } ),
			missingForm: await fetch( '/wp-json/leadloop/v1/submit/99999999', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' } ).then( ( response ) => response.status ),
			saveAsVisitor: await fetch( '/wp-json/leadloop/v1/forms/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { title: 'hacked', fields: [], settings: {} } ) } ).then( ( response ) => response.status ),
		};
	}, formId );
	check( 'submission without a nonce is rejected (403)', api.noNonce === 403, api.noNonce );
	check( 'honeypot submission gets a fake success (200)', api.honeypot === 200, api.honeypot );
	check( 'unknown form returns 404', api.missingForm === 404, api.missingForm );
	check( 'logged-out visitor cannot save a form (401)', api.saveAsVisitor === 401, api.saveAsVisitor );
	await visitorContext.close();

	// Emails captured by the local mail catcher.
	await page.waitForTimeout( 1500 );
	const mail = await ( await fetch( MAILPIT + '/search?query=' + encodeURIComponent( visitorEmail ) ) ).json();
	const subjects = ( mail.messages || [] ).map( ( message ) => message.Subject + ' -> ' + message.To.map( ( to ) => to.Address ).join() );
	const adminMail = ( mail.messages || [] ).filter( ( message ) => message.Subject.startsWith( 'New submission:' ) )[ 0 ];
	const replyMail = ( mail.messages || [] ).filter( ( message ) => message.To.some( ( to ) => to.Address === visitorEmail ) )[ 0 ];
	check( 'admin notification email sent with form title in subject', !! adminMail && adminMail.Subject === 'New submission: QA quote form ' + stamp, subjects.join( ' || ' ) );
	check( 'admin email has Reply-To set to the visitor', !! adminMail && ( adminMail.ReplyTo || [] ).some( ( replyTo ) => replyTo.Address === visitorEmail ), adminMail && JSON.stringify( adminMail.ReplyTo ) );
	check( 'auto-reply sent to the visitor', !! replyMail, subjects.join( ' || ' ) );
	if ( adminMail ) {
		const body = ( await ( await fetch( MAILPIT + '/message/' + adminMail.ID ) ).json() ).HTML;
		check( 'admin email lists the answers incl. server total', body.includes( 'QA Visitor' ) && body.includes( '$225.00' ) && body.includes( 'Deep clean' ) );
		check( 'admin email escapes submitted HTML', ! body.includes( '<b>bold</b>' ) );
	}
	if ( replyMail ) {
		const body = ( await ( await fetch( MAILPIT + '/message/' + replyMail.ID ) ).json() ).HTML;
		check( 'auto-reply replaces {all_fields} with the answers', ! body.includes( '{all_fields}' ) && body.includes( 'QA Visitor' ) );
	}

	// Submissions list.
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop-submissions&form_id=' + formId, { waitUntil: 'load' } );
	check( 'submissions page loads without PHP errors', ! ( await phpNoise( page ) ) );
	const rows = page.locator( '.wp-list-table tbody tr:not(.no-items)' );
	check( 'exactly one submission stored (honeypot and no-nonce attempts were not)', ( await rows.count() ) === 1, await rows.count() );
	check( 'list row shows a summary of the answers', ( await rows.first().innerText() ).includes( 'QA Visitor' ), await rows.first().innerText() );
	await shot( page, 'e2e-submissions.png' );

	await rows.first().hover();
	await rows.first().getByRole( 'link', { name: 'View' } ).first().click();
	await page.waitForLoadState( 'load' );
	const detail = await page.locator( '.leadloop-detail' ).innerText();
	check( 'detail view shows every answer', [ 'QA Visitor', visitorEmail, 'Deep clean', '$225.00', 'Line one' ].every( ( text ) => detail.includes( text ) ), detail );
	check( 'detail view shows submitted HTML as text', detail.includes( '<b>bold</b>' ) || detail.includes( 'bold' ) && ( await page.locator( '.leadloop-answers b' ).count() ) === 0 );
	check( 'detail view shows the source page', detail.includes( 'leadloop-qa-page' ), detail );
	await shot( page, 'e2e-submission-detail.png' );

	// Forms list after: count + copy button.
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop', { waitUntil: 'load' } );
	const formRow = page.locator( '.leadloop-table tbody tr', { hasText: 'QA quote form ' + stamp } );
	check( 'new form listed', ( await page.locator( '.leadloop-table tbody tr' ).count() ) === formsBefore + 1 && ( await formRow.count() ) === 1 );
	check( 'list shows the submission count', ( await formRow.locator( '.leadloop-count' ).textContent() ).trim() === '1' );
	await context.grantPermissions( [ 'clipboard-read', 'clipboard-write' ] );
	await formRow.locator( '.leadloop-shortcode__copy' ).click();
	check( 'copy button gives feedback', ( await formRow.locator( '.leadloop-shortcode__copy' ).textContent() ).trim() === 'Copied' );
	await shot( page, 'e2e-forms-after.png' );

	// Admin screens at narrow widths.
	for ( const width of [ 782, 390 ] ) {
		await page.setViewportSize( { width, height: 850 } );
		for ( const slug of [ 'leadloop', 'leadloop-submissions', 'leadloop-builder&form_id=' + formId ] ) {
			await page.goto( SITE + '/wp-admin/admin.php?page=' + slug, { waitUntil: 'load' } );
			const pageOverflow = await page.evaluate( () => document.documentElement.scrollWidth - document.documentElement.clientWidth );
			check( 'no horizontal overflow: ' + slug.split( '&' )[ 0 ] + ' at ' + width + 'px', pageOverflow <= 0, pageOverflow + 'px' );
			await shot( page, 'e2e-' + slug.split( '&' )[ 0 ] + '-' + width + '.png' );
		}
	}
	await page.setViewportSize( { width: 1440, height: 900 } );

	check( 'no console or page errors in wp-admin', problems.length === 0, problems.join( ' | ' ) );

	console.log( results.join( '\n' ) );
	console.log( '\nFORM_ID=' + formId + ' PAGE_ID=' + created.id + ' PAGE=' + created.link );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? failed + ' FAILED' : 'ALL ' + results.length + ' PASSED' );
	await browser.close();
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => {
	console.log( results.join( '\n' ) );
	console.error( 'QA SCRIPT ERROR', error.message.split( '\n' ).slice( 0, 15 ).join( '\n' ) );
	process.exit( 2 );
} );
