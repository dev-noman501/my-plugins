// Removes the demo (recipes, sample people, tags, form and private page) so it can be rebuilt.
const { SITE, launch, login } = require( './lib' );
const admin = ( query ) => SITE + '/wp-admin/admin.php?page=' + query;
( async () => {
	const { browser, page } = await launch();
	page.on( 'dialog', ( dialog ) => dialog.accept() );
	await login( page );
	const removeRows = async ( query, rowSelector, pattern, notice ) => {
		await page.goto( admin( query ), { waitUntil: 'load' } );
		const rows = page.locator( rowSelector ).filter( { hasText: pattern } );
		let removed = 0;
		while ( ( await rows.count() ) > 0 ) {
			await Promise.all( [ page.waitForURL( notice ), rows.first().locator( 'a.leadloop-danger' ).click() ] );
			await page.waitForLoadState( 'load' );
			removed++;
		}
		return removed;
	};
	const workflows = await removeRows( 'leadloop-workflows', 'tr.leadloop-workflow-row', /^\s*Recipe \d/, /leadloop_notice=workflow_deleted/ );
	await page.goto( admin( 'leadloop-contacts&s=555010120' ), { waitUntil: 'load' } );
	const contacts = await page.locator( '.wp-list-table tbody tr:not(.no-items)' ).count();
	if ( contacts ) {
		await page.locator( '#cb-select-all-1' ).check();
		await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
		await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#doaction' ).click() ] );
	}
	const tags = await removeRows( 'leadloop-tags', '.leadloop-table tbody tr', /new lead|big job/, /leadloop_notice=/ );
	const forms = await removeRows( 'leadloop', '.leadloop-table tbody tr', /Quote request/, /leadloop_notice=form_deleted/ );
	await page.goto( SITE + '/wp-admin/edit.php?post_type=page', { waitUntil: 'load' } );
	const pages = await page.evaluate( async () => {
		const headers = { 'X-WP-Nonce': window.wpApiSettings.nonce };
		const list = await ( await fetch( '/wp-json/wp/v2/pages?slug=leadloop-demo-quote-request&status=any&_fields=id,slug', { credentials: 'same-origin', headers } ) ).json();
		const out = [];
		for ( const item of list ) {
			out.push( item.id + ':' + ( await fetch( '/wp-json/wp/v2/pages/' + item.id + '?force=true', { method: 'DELETE', credentials: 'same-origin', headers } ) ).status );
		}
		return out;
	} );
	console.log( JSON.stringify( { workflows, contacts, tags, forms, pages } ) );
	await browser.close();
} )().catch( ( error ) => { console.error( 'ERROR', error.message.split( '\n' )[ 0 ] ); process.exit( 2 ); } );
