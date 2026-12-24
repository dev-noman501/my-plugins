// Checks that admin notices from other plugins stay outside the builder interface.
const path = require( 'path' );
const { SITE, launch, login } = require( './lib' );
( async () => {
	const { browser, page, problems } = await launch( { width: 1440, height: 900 } );
	await login( page );
	await page.goto( SITE + '/wp-admin/admin.php?page=leadloop-builder', { waitUntil: 'load' } );
	await page.waitForTimeout( 500 );
	console.log( 'notices inside builder:', await page.locator( '#leadloop-builder .notice, #leadloop-builder .updated, #leadloop-builder .error' ).count() );
	console.log( 'notices on page:', await page.locator( '.wrap .notice, #wpbody-content > .notice, .update-nag' ).count() );
	const builderTop = ( await page.locator( '#leadloop-builder' ).boundingBox() ).y;
	const noticeBottoms = await page.locator( '.wrap > .notice' ).evaluateAll( ( nodes ) => nodes.map( ( node ) => node.getBoundingClientRect().bottom ) );
	console.log( 'builder top:', builderTop, 'notice bottoms:', noticeBottoms.join() );
	console.log( 'palette items:', await page.locator( '.llb-palette-item' ).count(), 'errors:', problems.join( ' | ' ) || 'none' );
	await page.screenshot( { path: path.join( __dirname, 'e2e-builder-notices.png' ) } );
	await browser.close();
} )();
