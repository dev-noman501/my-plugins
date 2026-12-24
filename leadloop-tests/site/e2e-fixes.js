/**
 * Checks for the fixes made after the code review. Throwaway data is removed.
 *
 * Usage: WP_PASS=... node e2e-fixes.js
 */
const fs = require( 'fs' );
const { SITE, launch, login } = require( './lib' );

const MAILPIT = process.env.MAILPIT_API;
const stamp = String( Date.now() );
const short = stamp.slice( -7 );
const results = [];
const check = ( name, ok, detail ) => results.push( ( ok ? 'PASS' : 'FAIL' ) + '  ' + name + ( ok || detail === undefined ? '' : '  -> ' + detail ) );
const admin = ( query ) => SITE + '/wp-admin/admin.php?page=' + query;
const sleep = ( ms ) => new Promise( ( resolve ) => setTimeout( resolve, ms ) );
const mailCount = async ( query ) => ( await ( await fetch( MAILPIT + '/search?query=' + encodeURIComponent( query ) ) ).json() ).messages.length;
const longTag = 'نئے گاہک جو ویب سائٹ سے آئے ہیں ' + short;
const optionLabel = '< 10 staff & "small" ' + short;

( async () => {
	const { browser, page } = await launch();
	page.on( 'dialog', ( dialog ) => dialog.accept() );
	await login( page );
	await page.goto( admin( 'leadloop-builder' ), { waitUntil: 'load' } );
	const nonce = await page.evaluate( () => window.leadloopBuilder.nonce );

	const setup = await page.evaluate( async ( a ) => {
		const post = async ( route, body ) => ( await ( await fetch( '/wp-json/leadloop/v1/' + route, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': a.nonce }, body: JSON.stringify( body ) } ) ).json() );
		const form = await post( 'forms/0', {
			title: 'QA throwaway fixes ' + a.stamp,
			fields: [
				{ id: 'text_1', type: 'text', label: 'Name <b>', help: 'Less than < 5', placeholder: 'a < b' },
				{ id: 'email_1', type: 'email', label: 'Email' },
				{ id: 'tel_1', type: 'tel', label: 'Phone' },
				{ id: 'select_1', type: 'select', label: 'Size', options: [ { label: a.optionLabel, value: '5' }, { label: 'Big', value: '9' } ] },
				{ id: 'calculation_1', type: 'calculation', label: 'Total', formula: '{select_1} * 2' },
			],
			settings: { notify_enabled: false, success_message: '   ', contact_tags: a.longTag },
		} );
		const main = await post( 'workflows/0', { title: 'QA wf fixes ' + a.stamp, enabled: true, trigger: { type: 'form_submitted', form_id: form.id }, steps: [
			{ id: 'first', type: 'send_email', to: 'custom', to_address: 'first' + a.stamp + '@example.com', subject: 'First', message: 'x' },
			{ id: 'pause', type: 'wait', amount: 1, unit: 'minutes' },
			{ id: 'second', type: 'send_email', to: 'custom', to_address: 'second' + a.stamp + '@example.com', subject: 'Second {name}', message: 'x' },
		] } );
		const tagged = await post( 'workflows/0', { title: 'QA wf fixes tag ' + a.stamp, enabled: true, trigger: { type: 'tag_added', tag: a.longTag }, steps: [
			{ type: 'condition', rule: 'has_tag', tag: a.longTag },
			{ type: 'send_email', to: 'custom', to_address: 'tagged' + a.stamp + '@example.com', subject: 'Tagged', message: 'x' },
		] } );
		const auto = await post( 'workflows/0', { title: 'QA wf fixes ids ' + a.stamp, enabled: false, trigger: { type: 'contact_created' }, steps: [ { type: 'wait', amount: 1, unit: 'days' } ] } );
		const resaved = await post( 'workflows/' + auto.id, auto.workflow );
		const token = ( await ( await fetch( '/wp-json/leadloop/v1/token' ) ).json() ).nonce;
		const send = async ( fields ) => ( await fetch( '/wp-json/leadloop/v1/submit/' + form.id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( { nonce: token, fields, page_url: window.location.origin + '/?x=' + 'a'.repeat( 2500 ) } ) } ) ).status;
		const first = await send( { text_1: 'Fix One', email_1: 'qa.fixa' + a.stamp + '@example.com', tel_1: '+1 777 ' + a.short, select_1: a.optionLabel } );
		const second = await send( { text_1: 'Fix Two', email_1: 'qa.fixb' + a.stamp + '@example.com', tel_1: '+1 777 ' + a.short, select_1: 'Big' } );
		return { form, main, tagged, idBefore: auto.workflow.steps[ 0 ].id, idAfter: resaved.workflow.steps[ 0 ].id, first, second };
	}, { nonce, stamp, short, longTag, optionLabel } );
	const submittedAt = Date.now();
	const saved = setup.form.form;

	check( 'labels, help and placeholder keep a typed "<" as plain text', saved.fields[ 0 ].help === 'Less than < 5' && saved.fields[ 0 ].placeholder === 'a < b' && saved.fields[ 3 ].options[ 0 ].label === optionLabel, JSON.stringify( [ saved.fields[ 0 ], saved.fields[ 3 ].options[ 0 ] ] ) );
	check( 'HTML tags typed into a label are still removed', saved.fields[ 0 ].label === 'Name', saved.fields[ 0 ].label );
	check( 'an option whose label contains "<", "&" and quotes can be submitted, even with an over-long page address', setup.first === 200 && setup.second === 200, setup.first + ',' + setup.second );
	check( 'empty success message falls back to the default', saved.settings.success_message.trim().length > 0, JSON.stringify( saved.settings.success_message ) );
	check( 'generated step IDs stay the same when the workflow is saved again', setup.idBefore === setup.idAfter && setup.idBefore === setup.idBefore.toLowerCase(), setup.idBefore + ' / ' + setup.idAfter );

	// Submission stored the option and the server-side total.
	await page.goto( admin( 'leadloop-submissions&form_id=' + saved.id ), { waitUntil: 'load' } );
	const [ download ] = await Promise.all( [ page.waitForEvent( 'download' ), page.getByRole( 'link', { name: 'Export CSV' } ).click() ] );
	const csv = fs.readFileSync( await download.path(), 'utf8' );
	check( 'option with "<" is stored and its value is used in the total (5 * 2 = 10)', csv.includes( '< 10 staff & ""small"" ' + short ) && /,"?10(\.00)?"?/.test( csv ), csv );
	check( 'CSV doubles quotes inside values', csv.includes( '""small""' ), csv );

	// Long non-Latin tag.
	await page.goto( admin( 'leadloop-contacts&s=' + stamp ), { waitUntil: 'load' } );
	const rows = page.locator( '.wp-list-table tbody tr:not(.no-items)' );
	check( 'two people with the same phone but different emails stay two contacts', ( await rows.count() ) === 2, await rows.count() );
	check( 'a long tag in a non-Latin script is created and put on the contacts', ( await rows.filter( { hasText: longTag } ).count() ) === 2, await page.locator( '.wp-list-table tbody' ).innerText() );
	check( 'workflow triggered by that tag runs and its tag condition passes', ( await mailCount( 'to:tagged' + stamp + '@example.com' ) ) === 2, await mailCount( 'to:tagged' + stamp + '@example.com' ) );

	// Edit the newer contact, which shares its phone number with the older one.
	const newer = rows.filter( { hasText: 'Fix Two' } );
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), newer.locator( 'a' ).first().click() ] );
	await page.fill( 'input[name="contact_name"]', 'Fix Two Renamed' );
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), page.locator( 'form:has(input[name="contact_name"]) button[type="submit"], form:has(input[name="contact_name"]) input[type="submit"]' ).first().click() ] );
	const afterSave = await page.locator( '.leadloop-admin' ).innerText();
	check( 'a contact that shares a phone number can be renamed', ( await page.locator( 'input[name="contact_name"]' ).inputValue() ) === 'Fix Two Renamed' && ! /already uses/.test( afterSave ), afterSave.slice( 0, 200 ) );
	const otherEmail = 'qa.fixa' + stamp + '@example.com';
	await page.fill( 'input[name="contact_email"]', otherEmail );
	await page.evaluate( () => ( document.querySelector( 'input[name="contact_name"]' ).form.noValidate = true ) );
	await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), page.locator( 'form:has(input[name="contact_name"]) button[type="submit"], form:has(input[name="contact_name"]) input[type="submit"]' ).first().click() ] );
	check( 'changing the email to one another contact uses is still refused', /already uses/.test( await page.locator( '.leadloop-admin' ).innerText() ) );

	// Waiting runs survive an edit: remove the first step and add one in front while two contacts wait.
	check( 'first email sent to both before the wait', ( await mailCount( 'to:first' + stamp + '@example.com' ) ) === 2 );
	const edited = await page.evaluate( async ( a ) => {
		const steps = a.workflow.steps.filter( ( step ) => step.id !== 'first' );
		steps.unshift( { id: 'extra', type: 'add_tag', tags: 'QA Edited ' + a.stamp } );
		const response = await fetch( '/wp-json/leadloop/v1/workflows/' + a.workflow.id, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': a.nonce }, body: JSON.stringify( Object.assign( {}, a.workflow, { steps } ) ) } );
		return ( await response.json() ).workflow.steps.map( ( step ) => step.id ).join();
	}, { nonce, stamp, workflow: setup.main.workflow } );
	check( 'workflow edited while contacts wait (steps now: extra, pause, second)', edited === 'extra,pause,second', edited );
	let secondMails = 0;
	while ( Date.now() - submittedAt < 200000 ) {
		await sleep( 10000 );
		await fetch( SITE + '/wp-cron.php?doing_wp_cron=' + ( Date.now() / 1000 ).toFixed( 6 ) ).catch( () => {} );
		await sleep( 2000 );
		secondMails = await mailCount( 'to:second' + stamp + '@example.com' );
		if ( secondMails >= 2 ) {
			break;
		}
	}
	check( 'after the wait both contacts continue with the right step (second email sent once each)', secondMails === 2, secondMails );
	await page.goto( admin( 'leadloop-workflows&activity=' + setup.main.id ), { waitUntil: 'load' } );
	const logs = ( await page.locator( 'tr.leadloop-run-row .leadloop-log' ).allTextContents() ).join( ' | ' );
	check( 'no run repeated the wait or ran the newly added first step', ( logs.match( /Waiting 1 minute/g ) || [] ).length === 2 && ! /QA Edited/.test( logs ) && ( await page.locator( '.leadloop-stat--done .leadloop-stat__value' ).innerText() ).trim() === '2', logs );

	// Clean up.
	await page.goto( admin( 'leadloop-workflows' ), { waitUntil: 'load' } );
	const wfRows = page.locator( 'tr.leadloop-workflow-row', { hasText: 'QA wf fixes' } );
	while ( ( await wfRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=workflow_deleted/ ), wfRows.first().locator( 'a.leadloop-danger' ).click() ] );
		await page.waitForLoadState( 'load' );
	}
	await page.goto( admin( 'leadloop-contacts&s=' + stamp ), { waitUntil: 'load' } );
	await page.locator( '#cb-select-all-1' ).check();
	await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
	await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#doaction' ).click() ] );
	await page.goto( admin( 'leadloop-tags' ), { waitUntil: 'load' } );
	const tagRows = page.locator( '.leadloop-table tbody tr' ).filter( { hasText: short } );
	const tagCount = await tagRows.count();
	while ( ( await tagRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), tagRows.first().locator( 'a.leadloop-danger' ).click() ] );
		await page.waitForLoadState( 'load' );
	}
	await page.goto( admin( 'leadloop' ), { waitUntil: 'load' } );
	const formRows = page.locator( '.leadloop-table tbody tr', { hasText: 'QA throwaway fixes' } );
	while ( ( await formRows.count() ) > 0 ) {
		await Promise.all( [ page.waitForURL( /leadloop_notice=form_deleted/ ), formRows.first().locator( 'a.leadloop-danger' ).click() ] );
	}
	check( 'cleanup done (1 tag removed)', tagCount === 1 && ( await formRows.count() ) === 0, tagCount );

	console.log( results.join( '\n' ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	await browser.close();
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => { console.log( results.join( '\n' ) ); console.error( 'SCRIPT ERROR (stamp ' + stamp + ')', error.message.split( '\n' ).slice( 0, 12 ).join( '\n' ) ); process.exit( 2 ); } );
