// Mobile-width check of the admin list screens: screenshots plus horizontal overflow.
const path = require( 'path' );
const { SITE, launch, login } = require( './lib' );
const outDir = process.argv[ 2 ];
( async () => {
	const { browser, page } = await launch( { width: 390, height: 844 } );
	await login( page );
	for ( const name of [ 'leadloop', 'leadloop-contacts', 'leadloop-submissions', 'leadloop-workflows', 'leadloop-tags' ] ) {
		await page.goto( SITE + '/wp-admin/admin.php?page=' + name, { waitUntil: 'load' } );
		const overflow = await page.evaluate( () => document.documentElement.scrollWidth - window.innerWidth );
		await page.locator( '.leadloop-admin' ).screenshot( { path: path.join( outDir, 'm-' + name + '.png' ) } );
		console.log( name, 'overflow', overflow );
	}
	await browser.close();
} )();
