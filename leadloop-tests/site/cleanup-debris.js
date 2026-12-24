// Removes the QA forms and QA pages left by e2e.js runs.
const { SITE, launch, login } = require( './lib' );
( async () => {
	const { browser, page } = await launch();
	page.on( 'dialog', ( dialog ) => dialog.accept() );
	await login( page );
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop', { waitUntil: 'load' } );
	const rows = page.locator( '.leadloop-table tbody tr', { hasText: 'QA quote form' } );
	let forms = 0;
	while ( ( await rows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=form_deleted/ ), rows.first().locator( 'a.leadloop-danger' ).click() ] );
		forms++;
	}
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop-contacts&s=visitor', { waitUntil: 'load' } );
	const contacts = await page.locator( '.wp-list-table tbody tr:not(.no-items)' ).allInnerTexts();
	if ( contacts.length && contacts.every( ( text ) => /visitor\d+@example\.com/.test( text ) ) ) {
		await page.locator( '#cb-select-all-1' ).check();
		await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
		await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#doaction' ).click() ] );
	}
	await page.goto( SITE + '/wp-admin/edit.php?post_type=page', { waitUntil: 'load' } );
	const pages = await page.evaluate( async () => {
		const nonce = window.wpApiSettings.nonce;
		const list = await ( await fetch( '/wp-json/wp/v2/pages?search=LeadLoop QA page&status=any&per_page=20&_fields=id,slug,title', { credentials: 'same-origin', headers: { 'X-WP-Nonce': nonce } } ) ).json();
		const out = [];
		for ( const item of list ) {
			if ( /^leadloop-qa-page(-\d+)?$/.test( item.slug ) && item.title.rendered === 'LeadLoop QA page' ) {
				const response = await fetch( '/wp-json/wp/v2/pages/' + item.id + '?force=true', { method: 'DELETE', credentials: 'same-origin', headers: { 'X-WP-Nonce': nonce } } );
				out.push( item.id + ':' + item.slug + ':' + response.status );
			}
		}
		return out;
	} );
	console.log( 'forms deleted: ' + forms + ', test contacts: ' + contacts.length + ', pages: ' + JSON.stringify( pages ) );
	await browser.close();
} )().catch( ( error ) => { console.error( 'ERROR', error.message.split( '\n' )[ 0 ] ); process.exit( 2 ); } );
