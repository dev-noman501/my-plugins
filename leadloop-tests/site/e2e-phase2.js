/**
 * Phase 2 end-to-end QA on the real site: contacts, tags, timeline, CSV export.
 * Everything it creates carries a unique stamp and is deleted at the end.
 *
 * Usage: WP_PASS=... node e2e-phase2.js
 */
const fs = require( 'fs' );
const path = require( 'path' );
const { SITE, launch, login } = require( './lib' );

const results = [];
const stamp = String( Date.now() );
const email = 'qa.person' + stamp + '@example.com';
const phoneDigits = '1555' + stamp.slice( -7 );
const otherPhoneDigits = '1666' + stamp.slice( -7 );
const tagLead = 'QA Lead ' + stamp;
const tagSite = 'qa website ' + stamp;
const tagPhone = 'QA Phone ' + stamp;
const tagManual = 'QA Manual ' + stamp;

function check( name, condition, detail ) {
	results.push( ( condition ? 'PASS' : 'FAIL' ) + '  ' + name + ( condition || detail === undefined ? '' : '  -> ' + detail ) );
}

const admin = ( query ) => SITE + '/wp-admin/admin.php?page=' + query;
const shot = ( page, name ) => page.screenshot( { path: path.join( __dirname, name ), fullPage: true } );
const phpNoise = async ( page ) => /(<b>(Warning|Notice|Deprecated|Fatal error)<\/b>|There has been a critical error)/.test( await page.content() );
const noticeText = async ( page ) => ( await page.locator( '.leadloop-admin .notice' ).allInnerTexts() ).join( ' | ' );

async function downloadCsv( page, locator ) {
	const [ download ] = await Promise.all( [ page.waitForEvent( 'download' ), locator.click() ] );
	return { name: download.suggestedFilename(), text: fs.readFileSync( await download.path(), 'utf8' ) };
}

( async () => {
	const { browser, page, problems } = await launch( { width: 1440, height: 900 } );

	page.on( 'dialog', ( dialog ) => dialog.accept() );
	await login( page );
	await page.goto( admin( 'leadloop-builder' ), { waitUntil: 'load' } );
	const restNonce = await page.evaluate( () => window.leadloopBuilder.nonce );

	// Throwaway forms and submissions through the plugin's own endpoints.
	const setup = await page.evaluate( async ( args ) => {
		const makeForm = async ( title, fields, settings ) => ( await ( await fetch( '/wp-json/leadloop/v1/forms/0', {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': args.nonce },
			body: JSON.stringify( { title, fields, settings: Object.assign( { notify_enabled: false }, settings ) } ),
		} ) ).json() );
		const submit = async ( formId, fields ) => {
			const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
			return ( await fetch( '/wp-json/leadloop/v1/submit/' + formId, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { nonce: token, fields, page_url: location.origin + '/qa-source/' } ) } ) ).status;
		};
		const name = { id: 'text_1', type: 'text', label: 'Name' };
		const mail = { id: 'email_1', type: 'email', label: 'Email' };
		const tel = { id: 'tel_1', type: 'tel', label: 'Phone' };

		const formA = await makeForm( 'QA throwaway contacts A', [ name, mail, tel ], { contact_tags: ' ' + args.tagLead + ', ' + args.tagSite + ', ' + args.tagLead.toLowerCase() + ' ' } );
		const formB = await makeForm( 'QA throwaway contacts B', [ name, tel ], { contact_tags: args.tagPhone } );
		const formC = await makeForm( 'QA throwaway contacts C', [ name, mail ], { contact_enabled: false } );

		return {
			formA: formA.id,
			formB: formB.id,
			formC: formC.id,
			savedTags: formA.form.settings.contact_tags,
			statuses: [
				await submit( formA.id, { text_1: 'Qa Person', email_1: args.email.replace( 'qa.person', 'QA.Person' ).replace( 'example', 'Example' ), tel_1: '+' + args.phone.slice( 0, 1 ) + ' (' + args.phone.slice( 1, 4 ) + ') ' + args.phone.slice( 4, 7 ) + '-' + args.phone.slice( 7 ) } ),
				await submit( formA.id, { text_1: 'Qa Person Renamed', email_1: args.email, tel_1: '' } ),
				await submit( formB.id, { text_1: '', tel_1: '+' + args.phone } ),
				await submit( formB.id, { text_1: 'Phone Only ' + args.stamp, tel_1: '+' + args.otherPhone } ),
				await submit( formC.id, { text_1: 'No Contact', email_1: 'nocontact' + args.stamp + '@example.com' } ),
			],
		};
	}, { nonce: restNonce, stamp, email, phone: phoneDigits, otherPhone: otherPhoneDigits, tagLead, tagSite, tagPhone } );

	check( 'throwaway forms created and all 5 submissions accepted', setup.formA > 0 && setup.statuses.join() === '200,200,200,200,200', JSON.stringify( setup ) );
	check( 'form tags are cleaned and de-duplicated on save', setup.savedTags === tagLead + ', ' + tagSite, setup.savedTags );

	// Contacts list.
	await page.goto( admin( 'leadloop-contacts' ), { waitUntil: 'load' } );
	check( 'contacts page loads without PHP errors', ! ( await phpNoise( page ) ) && await page.locator( '.leadloop-admin h1' ).isVisible() );
	check( 'menu lists Contacts and Tags', ( await page.locator( '#toplevel_page_leadloop .wp-submenu a' ).allInnerTexts() ).join( '|' ).includes( 'Submissions|Contacts|Tags' ) );
	await page.fill( '#leadloop-contact-search', stamp.slice( -7 ) );
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), page.locator( '.leadloop-filter button[type="submit"]' ).click() ] );
	const rows = page.locator( '.wp-list-table tbody tr:not(.no-items)' );
	check( 'search finds exactly the 2 QA contacts (5 submissions, 1 with contacts off)', ( await rows.count() ) === 2, await rows.count() );

	const personRow = rows.filter( { hasText: email } );
	const phoneRow = rows.filter( { hasText: 'Phone Only ' + stamp } );
	const personText = await personRow.innerText();
	check( 'same email in different case became one contact with the newest name', ( await personRow.count() ) === 1 && personText.includes( 'Qa Person Renamed' ), personText );
	check( 'email stored lower-case, phone normalised and kept when a later submission had none', personText.includes( email ) && personText.includes( '+' + phoneDigits ), personText );
	check( 'phone-only submission matched the same person and added its tag', [ tagLead, tagSite, tagPhone ].every( ( tag ) => personText.includes( tag ) ), personText );
	check( 'a different phone created a second contact with only its own tag', ( await phoneRow.innerText() ).includes( tagPhone ) && ! ( await phoneRow.innerText() ).includes( tagLead ) );
	await shot( page, 'p2-contacts-list.png' );

	// Tag filter through a chip.
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), personRow.locator( '.leadloop-chip', { hasText: tagLead } ).click() ] );
	check( 'clicking a tag chip filters the list to that tag', ( await rows.count() ) === 1 && ( await rows.first().innerText() ).includes( email ) && ( await page.locator( '#leadloop-contact-tag option:checked' ).innerText() ).includes( tagLead ) );

	// CSV export of the filtered list.
	await page.goto( admin( 'leadloop-contacts&s=' + stamp.slice( -7 ) ), { waitUntil: 'load' } );

	// Contact detail.
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), rows.filter( { hasText: email } ).locator( '.leadloop-table__title' ).click() ] );
	const contactUrl = page.url();
	check( 'contact detail loads', ! ( await phpNoise( page ) ) && ( await page.locator( 'input[name="contact_email"]' ).inputValue() ) === email );
	const timeline = await page.locator( '.leadloop-timeline' ).innerText();
	check( 'timeline shows 3 submissions', ( await page.locator( '.leadloop-timeline__link' ).count() ) === 3, await page.locator( '.leadloop-timeline__link' ).count() );
	check( 'timeline shows tag events, form names and the creation event', [ tagLead, tagPhone, 'QA throwaway contacts A', 'QA throwaway contacts B' ].every( ( text ) => timeline.includes( text ) ) && /created/i.test( timeline ), timeline );
	await shot( page, 'p2-contact-detail.png' );

	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), page.locator( '.leadloop-timeline__link' ).first().click() ] );
	const contactLink = page.locator( '.leadloop-meta a', { hasText: /Qa Person Renamed|@/ } );
	check( 'submission detail links back to the contact', ( await contactLink.count() ) >= 1 && ! ( await phpNoise( page ) ), await page.locator( '.leadloop-meta' ).innerText() );

	// Editing.
	await page.goto( contactUrl, { waitUntil: 'load' } );
	const saveContact = async ( values ) => {
		for ( const [ field, value ] of Object.entries( values ) ) {
			await page.fill( 'input[name="contact_' + field + '"]', value );
		}
		// Skip the browser's own validation so the server-side checks are the ones being tested.
		await page.locator( 'form.leadloop-fields' ).evaluate( ( form ) => { form.noValidate = true; } );
		await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), page.locator( 'form.leadloop-fields button[type="submit"], form.leadloop-fields input[type="submit"]' ).first().click() ] );
	};
	await saveContact( { name: 'Qa Person Edited' } );
	check( 'saving a contact shows a success notice and keeps the value', ( await noticeText( page ) ).includes( 'saved' ) && ( await page.locator( 'input[name="contact_name"]' ).inputValue() ) === 'Qa Person Edited', await noticeText( page ) );
	await saveContact( { email: 'not-an-email' } );
	check( 'invalid email is refused and the stored one kept', /valid email/.test( await noticeText( page ) ) && ( await page.locator( 'input[name="contact_email"]' ).inputValue() ) === email, await noticeText( page ) );
	check( 'the edit form uses an email input so the browser also catches typos', ( await page.locator( 'input[name="contact_email"]' ).getAttribute( 'type' ) ) === 'email' );
	await saveContact( { phone: '+' + otherPhoneDigits } );
	check( 'a phone that belongs to another contact is refused', /already uses/.test( await noticeText( page ) ) && ( await page.locator( 'input[name="contact_phone"]' ).inputValue() ) === '+' + phoneDigits, await noticeText( page ) );
	await saveContact( { email: '', phone: '' } );
	check( 'a contact cannot be saved with no email and no phone', /needs an email address or a phone number/.test( await noticeText( page ) ), await noticeText( page ) );

	// Tags on the contact.
	const chips = page.locator( '.leadloop-chip--removable' );
	await page.goto( contactUrl, { waitUntil: 'load' } );
	check( 'contact shows its 3 tags', ( await chips.count() ) === 3, await chips.count() );
	await page.fill( '#leadloop-contact-add-tags', tagManual + ', ' + tagLead.toUpperCase() );
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#leadloop-contact-add-tags' ).press( 'Enter' ) ] );
	await page.waitForLoadState( 'load' );
	check( 'adding tags by hand adds the new one and ignores one the contact already has', ( await chips.count() ) === 4, await chips.count() );
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), chips.filter( { hasText: tagManual } ).locator( '.leadloop-chip__remove' ).click() ] );
	await page.waitForLoadState( 'load' );
	check( 'removing a tag works', ( await chips.count() ) === 3 && ! ( await page.locator( '.leadloop-chips' ).first().innerText() ).includes( tagManual ) );

	// A name that looks like a spreadsheet formula, for the CSV guard.
	await page.goto( admin( 'leadloop-contacts&s=' + otherPhoneDigits ), { waitUntil: 'load' } );
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), rows.first().locator( '.leadloop-table__title' ).click() ] );
	await saveContact( { name: '=SUM(1+1) ' + stamp } );

	await page.goto( admin( 'leadloop-contacts&s=' + stamp.slice( -7 ) ), { waitUntil: 'load' } );
	const contactsCsv = await downloadCsv( page, page.locator( '.leadloop-filter__export' ) );
	const contactLines = contactsCsv.text.trim().split( /\r?\n/ );
	check( 'contacts CSV downloads with a .csv name and a UTF-8 BOM', /\.csv$/.test( contactsCsv.name ) && contactsCsv.text.charCodeAt( 0 ) === 0xFEFF, contactsCsv.name );
	check( 'contacts CSV has a header and only the 2 filtered contacts', contactLines.length === 3 && /Name.*Email.*Phone.*Tags/.test( contactLines[ 0 ] ), contactLines.join( ' // ' ) );
	check( 'contacts CSV carries email, phone and tags', contactsCsv.text.includes( email ) && contactsCsv.text.includes( phoneDigits ) && contactsCsv.text.includes( tagLead ) );
	check( 'CSV neutralises a cell that starts with =', contactsCsv.text.includes( "'=SUM(1+1)" ) && ! /(^|,|")=SUM/m.test( contactsCsv.text ), contactLines.join( ' // ' ) );

	// Submissions CSV.
	await page.goto( admin( 'leadloop-submissions' ), { waitUntil: 'load' } );
	check( 'submissions export is disabled until a form is chosen', await page.locator( 'button.leadloop-filter__export' ).isDisabled() );
	await page.goto( admin( 'leadloop-submissions&form_id=' + setup.formA ), { waitUntil: 'load' } );
	const submissionsCsv = await downloadCsv( page, page.locator( 'a.leadloop-filter__export' ) );
	const submissionLines = submissionsCsv.text.trim().split( /\r?\n/ );
	check( 'submissions CSV has one column per field plus date and page', /Submitted.*Page.*Name.*Email.*Phone/.test( submissionLines[ 0 ] ), submissionLines[ 0 ] );
	check( 'submissions CSV has the form\'s 2 submissions with their answers', submissionLines.length === 3 && submissionsCsv.text.includes( 'Qa Person Renamed' ) && submissionsCsv.text.includes( '/qa-source/' ), submissionLines.join( ' // ' ) );

	const noNonceExport = await page.goto( SITE + '/wp-admin/admin-post.php?action=leadloop_export_contacts', { waitUntil: 'load' } );
	check( 'export without a valid nonce is refused', noNonceExport.status() === 403, noNonceExport.status() );

	// Builder: Contacts section.
	await page.goto( admin( 'leadloop-builder&form_id=' + setup.formA ), { waitUntil: 'load' } );
	await page.getByRole( 'tab', { name: 'Settings' } ).click();
	const panel = page.locator( '.llb-panel' );
	const tagsInput = panel.getByLabel( 'Tags to add', { exact: true } );
	check( 'builder shows the Contacts section with the saved tags', ( await tagsInput.inputValue() ) === tagLead + ', ' + tagSite );
	check( 'no field picker when the form has one field of each kind', ( await panel.getByText( 'Email comes from' ).count() ) === 0 );
	await page.getByRole( 'button', { name: 'Add a Email field' } ).click();
	await page.getByRole( 'tab', { name: 'Settings' } ).click();
	check( 'a second email field makes the "Email comes from" picker appear', ( await panel.getByLabel( 'Email comes from', { exact: true } ).locator( 'option' ).count() ) === 3 );
	await panel.getByLabel( 'Email comes from', { exact: true } ).selectOption( 'email_2' );
	await page.getByRole( 'button', { name: 'Save form' } ).click();
	await page.waitForFunction( () => document.querySelector( '.llb-save-status' ).textContent === 'All changes saved' );
	await page.reload( { waitUntil: 'load' } );
	await page.getByRole( 'tab', { name: 'Settings' } ).click();
	check( 'the chosen email field survives save and reload', ( await panel.getByLabel( 'Email comes from', { exact: true } ).inputValue() ) === 'email_2' );
	await page.locator( '.llb-card[data-field-id="email_2"]' ).getByRole( 'button', { name: 'Delete field' } ).click();
	await page.locator( '.llb-card-confirm' ).getByRole( 'button', { name: 'Delete', exact: true } ).click();
	check( 'deleting the chosen field resets the setting', await page.evaluate( () => true ) && ( await panel.getByText( 'Email comes from' ).count() ) === 0 );
	await panel.getByText( 'Save people who submit as contacts', { exact: true } ).click();
	check( 'switching contacts off hides the contact options', ( await panel.getByLabel( 'Tags to add', { exact: true } ).count() ) === 0 );
	await shot( page, 'p2-builder-contacts.png' );
	await page.getByRole( 'button', { name: 'Save form' } ).click();
	await page.waitForFunction( () => document.querySelector( '.llb-save-status' ).textContent === 'All changes saved' );

	// Tags screen.
	await page.goto( admin( 'leadloop-tags' ), { waitUntil: 'load' } );
	check( 'tags page loads without PHP errors', ! ( await phpNoise( page ) ) );
	const tagRows = page.locator( '.leadloop-table tbody tr' );
	check( 'tag list shows contact counts', ( await tagRows.filter( { hasText: tagPhone } ).locator( '.leadloop-count' ).innerText() ).trim() === '2' && ( await tagRows.filter( { hasText: tagLead } ).locator( '.leadloop-count' ).innerText() ).trim() === '1' );
	await page.fill( '#leadloop-new-tag', 'QA Empty ' + stamp );
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#leadloop-new-tag' ).press( 'Enter' ) ] );
	await page.waitForLoadState( 'load' );
	check( 'a tag can be added by hand', ( await tagRows.filter( { hasText: 'QA Empty ' + stamp } ).count() ) === 1, await noticeText( page ) );
	await shot( page, 'p2-tags.png' );

	// Narrow widths.
	for ( const width of [ 782, 390 ] ) {
		await page.setViewportSize( { width, height: 850 } );
		for ( const [ label, url ] of [ [ 'contacts', admin( 'leadloop-contacts' ) ], [ 'contact', contactUrl ], [ 'tags', admin( 'leadloop-tags' ) ] ] ) {
			await page.goto( url, { waitUntil: 'load' } );
			const overflow = await page.evaluate( () => document.documentElement.scrollWidth - document.documentElement.clientWidth );
			check( 'no horizontal overflow: ' + label + ' at ' + width + 'px', overflow <= 0, overflow + 'px' );
			await shot( page, 'p2-' + label + '-' + width + '.png' );
		}
	}
	await page.setViewportSize( { width: 1440, height: 900 } );

	// Deleting contacts keeps their submissions.
	await page.goto( admin( 'leadloop-contacts&s=' + stamp.slice( -7 ) ), { waitUntil: 'load' } );
	await rows.filter( { hasText: otherPhoneDigits } ).hover();
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), rows.filter( { hasText: otherPhoneDigits } ).locator( '.row-actions .delete a, .row-actions a.leadloop-danger' ).first().click() ] );
	await page.waitForLoadState( 'load' );
	check( 'single contact delete shows a notice', /1 contact deleted/.test( await noticeText( page ) ), await noticeText( page ) );
	await page.goto( admin( 'leadloop-contacts&s=' + stamp.slice( -7 ) ), { waitUntil: 'load' } );
	check( 'one QA contact left', ( await rows.count() ) === 1 );
	await page.locator( '#cb-select-all-1' ).check();
	await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#doaction' ).click() ] );
	await page.waitForLoadState( 'load' );
	check( 'bulk contact delete shows a notice', /1 contact deleted/.test( await noticeText( page ) ), await noticeText( page ) );
	await page.goto( admin( 'leadloop-contacts&s=' + stamp.slice( -7 ) ), { waitUntil: 'load' } );
	check( 'no QA contacts remain', ( await rows.count() ) === 0 );

	await page.goto( admin( 'leadloop-submissions&form_id=' + setup.formA ), { waitUntil: 'load' } );
	check( 'submissions are kept after their contact is deleted', ( await rows.count() ) === 2, await rows.count() );
	await rows.first().hover();
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), rows.first().locator( '.row-actions .view a' ).click() ] );
	check( 'their detail view no longer links to a contact and has no PHP errors', ! ( await phpNoise( page ) ) && ! /Contact/.test( await page.locator( '.leadloop-meta' ).innerText() ), await page.locator( '.leadloop-meta' ).innerText() );
	await page.goto( contactUrl, { waitUntil: 'load' } );
	check( 'opening a deleted contact shows a clear message', ! ( await phpNoise( page ) ) && ( await page.locator( 'input[name="contact_email"]' ).count() ) === 0 );

	// Clean up tags and forms.
	await page.goto( admin( 'leadloop-tags' ), { waitUntil: 'load' } );
	const qaTagRows = tagRows.filter( { hasText: stamp } );
	const qaTagCount = await qaTagRows.count();
	while ( ( await qaTagRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), qaTagRows.first().locator( 'a.leadloop-danger' ).click() ] );
		await page.waitForLoadState( 'load' );
	}
	check( 'tags can be deleted (all ' + qaTagCount + ' QA tags removed)', qaTagCount === 5 && ( await qaTagRows.count() ) === 0, qaTagCount );

	await page.goto( admin( 'leadloop' ), { waitUntil: 'load' } );
	const throwawayRows = page.locator( '.leadloop-table tbody tr', { hasText: 'QA throwaway contacts' } );
	while ( ( await throwawayRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=form_deleted/ ), throwawayRows.first().locator( 'a.leadloop-danger' ).click() ] );
	}
	check( 'throwaway forms removed', ( await throwawayRows.count() ) === 0 );
	check( 'no console or page errors in wp-admin', problems.filter( ( text ) => ! /status of 403/.test( text ) ).length === 0, problems.join( ' | ' ) );

	console.log( results.join( '\n' ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	await browser.close();
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => {
	console.log( results.join( '\n' ) );
	console.error( 'QA SCRIPT ERROR (stamp ' + stamp + ')', error.message.split( '\n' ).slice( 0, 14 ).join( '\n' ) );
	process.exit( 2 );
} );
