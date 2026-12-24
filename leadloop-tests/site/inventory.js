// Lists the LeadLoop data currently on the site (read-only).
const { SITE, launch, login } = require( './lib' );
( async () => {
	const { browser, page } = await launch();
	await login( page );
	for ( const [ slug, selector ] of [ [ 'leadloop', '.leadloop-table tbody tr' ], [ 'leadloop-contacts', '.wp-list-table tbody tr' ], [ 'leadloop-tags', '.leadloop-table tbody tr' ], [ 'leadloop-workflows', '.leadloop-table tbody tr, tr.leadloop-workflow-row' ], [ 'leadloop-submissions', '.wp-list-table tbody tr' ] ] ) {
		await page.goto( SITE + '/wp-admin/admin.php?page=' + slug, { waitUntil: 'load' } );
		const rows = await page.locator( selector ).allInnerTexts();
		console.log( '== ' + slug + ' (' + rows.length + ')' );
		rows.slice( 0, 12 ).forEach( ( row ) => console.log( '   ' + row.replace( /\s+/g, ' ' ).slice( 0, 150 ) ) );
	}
	const pages = await page.evaluate( async () => ( await ( await fetch( '/wp-json/wp/v2/pages?search=leadloop&status=any&per_page=20&_fields=id,slug,status,title', { credentials: 'same-origin', headers: { 'X-WP-Nonce': window.wpApiSettings ? window.wpApiSettings.nonce : '' } } ) ).json() ) );
	console.log( '== pages', JSON.stringify( pages ) );
	await browser.close();
} )();
