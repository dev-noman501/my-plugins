/**
 * End-to-end QA, part 2: copy button, delete flows (on a throwaway form) and narrow widths.
 * Uses the form created by e2e.js as the one that stays.
 *
 * Usage: WP_PASS=... node e2e-part2.js
 */
const path = require( 'path' );
const { SITE, launch, login } = require( './lib' );

const results = [];

function check( name, condition, detail ) {
	results.push( ( condition ? 'PASS' : 'FAIL' ) + '  ' + name + ( condition || detail === undefined ? '' : '  -> ' + detail ) );
}

const shot = ( page, name ) => page.screenshot( { path: path.join( __dirname, name ), fullPage: true } );
const phpNoise = async ( page ) => /(<b>(Warning|Notice|Deprecated|Fatal error)<\/b>|There has been a critical error)/.test( await page.content() );

( async () => {
	const { browser, page, problems } = await launch( { width: 1440, height: 900 } );
	const dialogs = [];

	page.on( 'dialog', ( dialog ) => {
		dialogs.push( dialog.message() );
		dialog.accept();
	} );

	await login( page );

	// Copy button on an http site (no Clipboard API): paste proves the copy worked.
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop', { waitUntil: 'load' } );
	const keptRow = page.locator( '.leadloop-table tbody tr', { hasText: 'QA quote form' } ).first();
	const shortcode = await keptRow.locator( '.leadloop-shortcode__input' ).inputValue();
	const keptFormId = Number( shortcode.match( /id="(\d+)"/ )[ 1 ] );
	await keptRow.locator( '.leadloop-shortcode__copy' ).click();
	await page.evaluate( () => {
		const box = document.createElement( 'textarea' );
		box.id = 'qa-paste';
		document.body.appendChild( box );
		box.focus();
	} );
	await page.keyboard.press( 'Control+v' );
	check( 'copy button really copies the shortcode', ( await page.locator( '#qa-paste' ).inputValue() ) === shortcode, await page.locator( '#qa-paste' ).inputValue() );

	// Same for the builder's copy button.
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop-builder&form_id=' + keptFormId, { waitUntil: 'load' } );
	const restNonce = await page.evaluate( () => window.leadloopBuilder.nonce );
	await page.getByRole( 'button', { name: 'Copy shortcode' } ).click();
	check( 'builder copy shows a success toast', ( await page.locator( '.llb-toast' ).textContent() ).includes( 'copied' ), await page.locator( '.llb-toast' ).textContent() );
	await page.locator( 'input[aria-label="Form name"]' ).fill( '' );
	await page.keyboard.press( 'Control+v' );
	check( 'builder copy really copies the shortcode', ( await page.locator( 'input[aria-label="Form name"]' ).inputValue() ) === shortcode );

	// Leaving with unsaved changes asks first (the title was just edited).
	const dialogsBefore = dialogs.length;
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop', { waitUntil: 'load' } );
	check( 'leaving the builder with unsaved changes warns first', dialogs.length === dialogsBefore + 1, dialogs.length - dialogsBefore );
	check( 'unsaved title edit was not persisted', ( await page.locator( '.leadloop-table tbody tr', { hasText: 'QA quote form' } ).count() ) >= 1 );

	// Throwaway form with three submissions, created through the plugin's own endpoints.
	const throwaway = await page.evaluate( async ( nonce ) => {
		const save = await fetch( '/wp-json/leadloop/v1/forms/0', {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': nonce },
			body: JSON.stringify( { title: 'QA throwaway form', fields: [ { id: 'text_1', type: 'text', label: 'Name', required: true } ], settings: { notify_enabled: false } } ),
		} );
		const formId = ( await save.json() ).id;
		const statuses = [];
		for ( const name of [ 'Delete me one', 'Delete me two', 'Delete me three' ] ) {
			const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
			const response = await fetch( '/wp-json/leadloop/v1/submit/' + formId, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { nonce: token, fields: { text_1: name } } ) } );
			statuses.push( response.status );
		}
		return { formId, statuses };
	}, restNonce );
	check( 'throwaway form created with 3 submissions', throwaway.formId > 0 && throwaway.statuses.join() === '200,200,200', JSON.stringify( throwaway ) );

	const listUrl = SITE + '/wp-admin/admin.php?page=leadloop-submissions&form_id=' + throwaway.formId;
	const rows = page.locator( '.wp-list-table tbody tr:not(.no-items)' );

	await page.goto( listUrl, { waitUntil: 'load' } );
	check( 'form filter shows only that form\'s submissions', ( await rows.count() ) === 3, await rows.count() );
	check( 'filter dropdown has the form selected', ( await page.locator( '#leadloop-filter-form' ).inputValue() ) === String( throwaway.formId ) );

	// Single delete from the row action.
	await rows.first().hover();
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), rows.first().locator( '.row-actions .delete a' ).click() ] );
	check( 'single delete asks for confirmation', dialogs[ dialogs.length - 1 ].includes( 'Delete this submission' ), dialogs[ dialogs.length - 1 ] );
	check( 'single delete shows a success notice', ( await page.locator( '.notice-success' ).innerText() ).includes( '1 submission deleted' ) && ! ( await phpNoise( page ) ) );
	await page.goto( listUrl, { waitUntil: 'load' } );
	check( 'single delete removed one row', ( await rows.count() ) === 2, await rows.count() );

	// Delete link without a valid nonce must fail.
	const forged = await page.goto( SITE + '/wp-admin/admin-post.php?action=leadloop_delete_form&form_id=' + keptFormId + '&_wpnonce=forged', { waitUntil: 'load' } );
	check( 'forged delete link is refused', forged.status() === 403, forged.status() );

	// Bulk delete.
	await page.goto( listUrl, { waitUntil: 'load' } );
	await page.locator( '#cb-select-all-1' ).check();
	await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), page.locator( '#doaction' ).click() ] );
	check( 'bulk delete shows a success notice', ( await page.locator( '.notice-success' ).innerText() ).includes( '2 submissions deleted' ), await page.locator( '.notice' ).allInnerTexts() );
	check( 'bulk delete keeps the form filter', page.url().includes( 'form_id=' + throwaway.formId ), page.url() );
	check( 'bulk delete removed the rows', ( await rows.count() ) === 0 );

	// Delete the throwaway form.
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop', { waitUntil: 'load' } );
	const throwawayRow = page.locator( '.leadloop-table tbody tr', { hasText: 'QA throwaway form' } );
	// Also removes the throwaway form left behind by an earlier interrupted run.
	while ( ( await throwawayRow.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=form_deleted/ ), throwawayRow.first().locator( 'a.leadloop-danger' ).click() ] );
	}
	check( 'form delete asks for confirmation', dialogs[ dialogs.length - 1 ].includes( 'Delete this form' ), dialogs[ dialogs.length - 1 ] );
	check( 'form delete shows a notice and removes the row', ( await page.locator( '.notice-success' ).innerText() ).includes( 'Form deleted' ) && ( await throwawayRow.count() ) === 0 );
	check( 'kept form is still there after the forged request', ( await page.locator( '.leadloop-table tbody tr', { hasText: 'QA quote form' } ).count() ) >= 1 );

	const deletedBuilder = await page.goto( SITE + '/wp-admin/admin.php?page=leadloop-builder&form_id=' + throwaway.formId, { waitUntil: 'load' } );
	check( 'builder for a deleted form shows a clear error', deletedBuilder.ok() && ( await page.locator( '.notice-error' ).innerText() ).includes( 'This form does not exist' ) );
	const deletedSubmit = await page.evaluate( ( id ) => fetch( '/wp-json/leadloop/v1/submit/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' } ).then( ( response ) => response.status ), throwaway.formId );
	check( 'deleted form no longer accepts submissions', deletedSubmit === 404, deletedSubmit );

	// Narrow widths inside wp-admin.
	for ( const width of [ 1024, 782, 390 ] ) {
		await page.setViewportSize( { width, height: 850 } );
		for ( const slug of [ 'leadloop', 'leadloop-submissions', 'leadloop-builder&form_id=' + keptFormId ] ) {
			await page.goto( SITE + '/wp-admin/admin.php?page=' + slug, { waitUntil: 'load' } );
			const overflow = await page.evaluate( () => document.documentElement.scrollWidth - document.documentElement.clientWidth );
			check( 'no horizontal overflow: ' + slug.split( '&' )[ 0 ] + ' at ' + width + 'px', overflow <= 0, overflow + 'px' );
			await shot( page, 'e2e-' + slug.split( '&' )[ 0 ] + '-' + width + '.png' );
		}
	}

	check( 'no console or page errors in wp-admin', problems.filter( ( text ) => ! /status of (403|404)/.test( text ) ).length === 0, problems.join( ' | ' ) );

	console.log( results.join( '\n' ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	await browser.close();
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => {
	console.log( results.join( '\n' ) );
	console.error( 'QA SCRIPT ERROR', error.message.split( '\n' ).slice( 0, 15 ).join( '\n' ) );
	process.exit( 2 );
} );
