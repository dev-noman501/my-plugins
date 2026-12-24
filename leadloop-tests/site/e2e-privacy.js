/**
 * Privacy tools QA on the real site: personal data export and erase for a
 * throwaway contact, and for submissions whose contact was deleted before
 * the request. Everything created is removed.
 *
 * Usage: WP_PASS=... node e2e-privacy.js
 */
const fs = require( 'fs' );
const { SITE, launch, login } = require( './lib' );

const stamp = String( Date.now() );
const mail = 'qa.privacy' + stamp + '@example.com';
const other = 'qa.keep' + stamp + '@example.com';
const gone = 'qa.gone' + stamp + '@example.com';
const results = [];
const check = ( name, ok, detail ) => results.push( ( ok ? 'PASS' : 'FAIL' ) + '  ' + name + ( ok || detail === undefined ? '' : '  -> ' + detail ) );
const admin = ( query ) => SITE + '/wp-admin/admin.php?page=' + query;

( async () => {
	const { browser, page } = await launch();
	page.on( 'dialog', ( dialog ) => dialog.accept() );
	await login( page );
	await page.goto( admin( 'leadloop-builder' ), { waitUntil: 'load' } );
	const nonce = await page.evaluate( () => window.leadloopBuilder.nonce );

	const formId = await page.evaluate( async ( a ) => {
		const form = await ( await fetch( '/wp-json/leadloop/v1/forms/0', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': a.nonce }, body: JSON.stringify( { title: 'QA throwaway privacy ' + a.stamp, fields: [ { id: 'text_1', type: 'text', label: 'Name' }, { id: 'email_1', type: 'email', label: 'Email' }, { id: 'textarea_1', type: 'textarea', label: 'Note' } ], settings: { notify_enabled: false, contact_tags: 'QA Privacy ' + a.stamp } } ) } ) ).json();
		const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
		const send = ( fields ) => fetch( '/wp-json/leadloop/v1/submit/' + form.id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { nonce: token, fields } ) } );
		await send( { text_1: 'Privacy Person', email_1: a.mail, textarea_1: 'First secret note' } );
		await send( { text_1: 'Privacy Person', email_1: a.mail, textarea_1: 'Second secret note' } );
		await send( { text_1: 'Keep Person', email_1: a.other, textarea_1: 'Other note' } );
		return form.id;
	}, { nonce, stamp, mail, other } );

	const addRequest = async ( screen, address ) => {
		await page.goto( SITE + '/wp-admin/' + screen, { waitUntil: 'load' } );
		await page.fill( '#username_or_email_for_privacy_request', address );
		const confirm = page.locator( '#send_confirmation_email' );
		if ( await confirm.count() ) {
			await confirm.uncheck();
		}
		await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), page.click( '#submit' ) ] );
		return page.locator( '#the-list tr', { hasText: address } ).first();
	};

	// Downloads the export of a listed request.
	const downloadExport = async ( row ) => {
		await row.hover();
		const [ download ] = await Promise.all( [ page.waitForEvent( 'download', { timeout: 60000 } ), row.locator( '.export-personal-data-handle' ).first().click() ] );
		return { name: download.suggestedFilename(), bytes: fs.readFileSync( await download.path() ) };
	};

	// Reads the export through WordPress's own JSON report inside the zip.
	const readZip = ( zipBytes ) => page.evaluate( async ( bytes ) => {
		const data = Uint8Array.from( bytes );
		const view = new DataView( data.buffer );
		const texts = [];
		let offset = 0;
		while ( offset + 30 < data.length && view.getUint32( offset, true ) === 0x04034b50 ) {
			const method = view.getUint16( offset + 8, true );
			const size = view.getUint32( offset + 18, true );
			const nameLength = view.getUint16( offset + 26, true );
			const extraLength = view.getUint16( offset + 28, true );
			const start = offset + 30 + nameLength + extraLength;
			const chunk = data.slice( start, start + size );
			if ( method === 8 ) {
				const stream = new Blob( [ chunk ] ).stream().pipeThrough( new DecompressionStream( 'deflate-raw' ) );
				texts.push( await new Response( stream ).text() );
			} else {
				texts.push( new TextDecoder().decode( chunk ) );
			}
			offset = start + size;
		}
		return texts.join( '\n' );
	}, Array.from( zipBytes ) );

	// Runs the erase of a listed request and waits until WordPress reports it done.
	const erase = async ( row, address ) => {
		await row.hover();
		await row.locator( '.remove-personal-data-handle' ).first().click();
		await page.waitForFunction( ( wanted ) => {
			const found = Array.from( document.querySelectorAll( '#the-list tr' ) ).find( ( item ) => item.textContent.includes( wanted ) );
			return ! found || /Completed|Erasure completed/i.test( found.textContent ) || document.querySelector( '.notice-success' );
		}, address, { timeout: 60000 } );
		await page.waitForTimeout( 1500 );
	};

	// Export.
	const exportRow = await addRequest( 'export-personal-data.php', mail );
	check( 'export request listed', ( await exportRow.count() ) === 1 );
	const exported = await downloadExport( exportRow );
	check( 'export file downloads as a zip', /\.zip$/.test( exported.name ) && exported.bytes.toString( 'latin1' ).startsWith( 'PK' ), exported.name );
	const report = await readZip( exported.bytes );
	check( 'export contains the contact: name, email, tag', report.includes( 'LeadLoop contact' ) && report.includes( 'Privacy Person' ) && report.includes( mail ) && report.includes( 'QA Privacy ' + stamp ), report.slice( 0, 300 ) );
	check( 'export contains both submissions with their answers and form name', report.includes( 'First secret note' ) && report.includes( 'Second secret note' ) && report.includes( 'QA throwaway privacy ' + stamp ) );
	check( 'export does not contain another person', ! report.includes( other ) && ! report.includes( 'Other note' ) );

	// Erase.
	await erase( await addRequest( 'erase-personal-data.php', mail ), mail );

	await page.goto( admin( 'leadloop-contacts&s=' + stamp ), { waitUntil: 'load' } );
	const contactText = await page.locator( '.wp-list-table tbody' ).innerText();
	check( 'erase removes the contact and keeps the other person', ! contactText.includes( mail ) && contactText.includes( other ), contactText );
	await page.goto( admin( 'leadloop-submissions&form_id=' + formId ), { waitUntil: 'load' } );
	const submissionText = await page.locator( '.wp-list-table tbody' ).innerText();
	check( 'erase removes that person\'s submissions only', ! submissionText.includes( mail ) && submissionText.includes( other ) && ( await page.locator( '.wp-list-table tbody tr:not(.no-items)' ).count() ) === 1, submissionText );

	// Submissions that lost their contact: the contact is deleted first, so only the email inside the answers links them.
	const goneStatus = await page.evaluate( async ( a ) => {
		const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
		const send = ( fields ) => fetch( '/wp-json/leadloop/v1/submit/' + a.formId, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { nonce: token, fields } ) } );
		return ( await send( { text_1: 'Gone Person', email_1: a.gone.toUpperCase(), textarea_1: 'Orphan secret note' } ) ).status;
	}, { formId, gone } );
	await page.goto( admin( 'leadloop-contacts&s=' + gone ), { waitUntil: 'load' } );
	const goneContacts = await page.locator( '.wp-list-table tbody tr:not(.no-items)' ).count();
	await page.locator( '#cb-select-all-1' ).check();
	await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#doaction' ).click() ] );
	await page.goto( admin( 'leadloop-contacts&s=' + gone ), { waitUntil: 'load' } );
	const goneContactsLeft = await page.locator( '.wp-list-table tbody tr:not(.no-items)' ).count();
	await page.goto( admin( 'leadloop-submissions&form_id=' + formId ), { waitUntil: 'load' } );
	const orphanText = await page.locator( '.wp-list-table tbody' ).innerText();
	check( 'deleting a contact keeps its submission', goneStatus === 200 && goneContacts === 1 && goneContactsLeft === 0 && orphanText.toLowerCase().includes( gone ), goneStatus + ' / ' + goneContacts + ' / ' + goneContactsLeft + ' / ' + orphanText );

	const goneReport = await readZip( ( await downloadExport( await addRequest( 'export-personal-data.php', gone ) ) ).bytes );
	check( 'export finds a submission that has no contact, by the email in its answers', goneReport.includes( 'Orphan secret note' ) && goneReport.includes( 'LeadLoop form submissions' ) && ! goneReport.includes( 'LeadLoop contact' ) && ! goneReport.includes( 'Other note' ), goneReport.slice( 0, 300 ) );

	await erase( await addRequest( 'erase-personal-data.php', gone ), gone );
	await page.goto( admin( 'leadloop-submissions&form_id=' + formId ), { waitUntil: 'load' } );
	const afterOrphanErase = await page.locator( '.wp-list-table tbody' ).innerText();
	check( 'erase removes a submission that has no contact and keeps the other person', ! afterOrphanErase.toLowerCase().includes( gone ) && afterOrphanErase.includes( other ) && ( await page.locator( '.wp-list-table tbody tr:not(.no-items)' ).count() ) === 1, afterOrphanErase );

	await page.goto( SITE + '/wp-admin/options-privacy.php?tab=policyguide', { waitUntil: 'load' } );
	check( 'privacy policy guide has the LeadLoop text', ( await page.content() ).includes( 'When you send one of our forms' ) );

	// Clean up: privacy requests, contact, tag, form.
	for ( const screen of [ 'export-personal-data.php', 'erase-personal-data.php' ] ) {
		await page.goto( SITE + '/wp-admin/' + screen, { waitUntil: 'load' } );
		const rows = page.locator( '#the-list tr' ).filter( { hasText: stamp } );
		while ( ( await rows.count() ) > 0 ) {
			await rows.first().locator( 'input[type="checkbox"]' ).check();
			await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
			await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), page.locator( '#doaction' ).click() ] );
		}
	}
	await page.goto( admin( 'leadloop-contacts&s=' + stamp ), { waitUntil: 'load' } );
	await page.locator( '#cb-select-all-1' ).check();
	await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#doaction' ).click() ] );
	await page.goto( admin( 'leadloop-tags' ), { waitUntil: 'load' } );
	const tagRows = page.locator( '.leadloop-table tbody tr' ).filter( { hasText: stamp } );
	while ( ( await tagRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), tagRows.first().locator( 'a.leadloop-danger' ).click() ] );
		await page.waitForLoadState( 'load' );
	}
	await page.goto( admin( 'leadloop' ), { waitUntil: 'load' } );
	const formRows = page.locator( '.leadloop-table tbody tr', { hasText: 'QA throwaway privacy' } );
	while ( ( await formRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=form_deleted/ ), formRows.first().locator( 'a.leadloop-danger' ).click() ] );
	}
	check( 'cleanup done', ( await formRows.count() ) === 0 );

	console.log( results.join( '\n' ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	await browser.close();
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => { console.log( results.join( '\n' ) ); console.error( 'SCRIPT ERROR (stamp ' + stamp + ')', error.message.split( '\n' ).slice( 0, 12 ).join( '\n' ) ); process.exit( 2 ); } );
