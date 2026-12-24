/**
 * Builds the demo that stays on the site: the "Quote request" form on a private
 * page, the four workflow recipes from the guide and three sample people.
 * Checks that every recipe behaves as the guide says. Nothing is deleted.
 *
 * Usage: WP_PASS=... node demo-setup.js
 */
const { SITE, launch, login } = require( './lib' );

const MAILPIT = process.env.MAILPIT_API;
const results = [];
const check = ( name, ok, detail ) => results.push( ( ok ? 'PASS' : 'FAIL' ) + '  ' + name + ( ok || detail === undefined ? '' : '  -> ' + detail ) );
const admin = ( query ) => SITE + '/wp-admin/admin.php?page=' + query;
const subjects = async ( query ) => ( await ( await fetch( MAILPIT + '/search?query=' + encodeURIComponent( query ) + '&limit=50' ) ).json() ).messages.map( ( message ) => message.Subject );
const people = [
	{ name: 'Sarah Miller', email: 'sarah.miller@example.com', phone: '+1 555 010 1201', service: 'Deep clean', rooms: '4', note: 'Please come on a weekday morning.' },
	{ name: 'James Carter', email: 'james.carter@example.com', phone: '+1 555 010 1202', service: 'Standard clean', rooms: '2', note: '' },
	{ name: 'Emily Stone', email: 'emily.stone@example.com', phone: '+1 555 010 1203', service: 'Move-out clean', rooms: '3', note: 'Moving out at the end of the month.' },
];

( async () => {
	const { browser, page, problems } = await launch( { width: 1360, height: 900 } );
	await login( page );
	await page.goto( admin( 'leadloop-builder' ), { waitUntil: 'load' } );
	const nonce = await page.evaluate( () => window.leadloopBuilder.nonce );
	const before = { sarah: ( await subjects( 'to:sarah.miller@example.com' ) ).length, sales: ( await subjects( 'to:sales@example.com' ) ).length };

	const ids = await page.evaluate( async ( a ) => {
		const post = async ( route, body ) => ( await ( await fetch( '/wp-json/' + route, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': a.nonce }, body: JSON.stringify( body ) } ) ).json() );
		const form = await post( 'leadloop/v1/forms/0', {
			title: 'Quote request',
			fields: [
				{ id: 'text_1', type: 'text', label: 'Full name', width: 'half', required: true, placeholder: 'Your name' },
				{ id: 'email_1', type: 'email', label: 'Email', width: 'half', required: true, placeholder: 'you@example.com' },
				{ id: 'tel_1', type: 'tel', label: 'Phone', width: 'half' },
				{ id: 'select_1', type: 'select', label: 'Service', width: 'half', required: true, options: [ { label: 'Standard clean', value: '80' }, { label: 'Deep clean', value: '150' }, { label: 'Move-out clean', value: '220' } ] },
				{ id: 'number_1', type: 'number', label: 'Number of rooms', required: true, min: '1', max: '20', help: 'The price is per room.' },
				{ id: 'calculation_1', type: 'calculation', label: 'Estimated total', formula: '{select_1} * {number_1}', decimals: 2, prefix: '$' },
				{ id: 'textarea_1', type: 'textarea', label: 'Anything we should know?' },
			],
			settings: {
				submit_label: 'Get my quote', success_message: 'Thank you! We will send your quote shortly.',
				notify_enabled: true, notify_to: 'sales@example.com', notify_subject: 'New quote request from {text_1}',
				reply_enabled: false,
				contact_enabled: true, contact_tags: 'new lead', contact_name_field: 'text_1', contact_email_field: 'email_1', contact_phone_field: 'tel_1',
			},
		} );
		const wf = ( title, enabled, trigger, steps ) => post( 'leadloop/v1/workflows/0', { title, enabled, trigger, steps } );
		const one = await wf( 'Recipe 1 – Thank every new lead', true, { type: 'form_submitted', form_id: form.id }, [
			{ type: 'send_email', to: 'contact', subject: 'Thanks for your request, {name}', message: 'Hello {name},\n\nWe received your quote request and will reply within one working day.\n\nYour estimate: {calculation_1}' },
		] );
		const two = await wf( 'Recipe 2 – Remind people who have not booked', true, { type: 'tag_added', tag: 'new lead' }, [
			{ type: 'wait', amount: 2, unit: 'days' },
			{ type: 'condition', rule: 'not_has_tag', tag: 'customer' },
			{ type: 'send_email', to: 'contact', subject: 'Any questions about your quote, {name}?', message: 'Hello {name},\n\nJust checking in. Reply to this email if you would like to book.' },
		] );
		const three = await wf( 'Recipe 3 – Tell the team about large requests', true, { type: 'form_submitted', form_id: form.id }, [
			{ type: 'condition', rule: 'field_greater', field_id: 'calculation_1', value: '300' },
			{ type: 'add_tag', tags: 'big job' },
			{ type: 'send_email', to: 'custom', to_address: 'sales@example.com', subject: 'Large request from {name}', message: '{all_fields}' },
		] );
		const four = await wf( 'Recipe 4 – Send new contacts to another app (add your webhook address, then switch on)', false, { type: 'contact_created' }, [
			{ type: 'webhook', url: '' },
		] );
		const demoPage = await post( 'wp/v2/pages', { title: 'LeadLoop demo – Quote request', status: 'private', content: '<!-- wp:shortcode -->[leadloop id="' + form.id + '"]<!-- /wp:shortcode -->' } );
		return { formId: form.id, one: one.id, two: two.id, three: three.id, four: four.id, pageId: demoPage.id, pageLink: demoPage.link };
	}, { nonce } );
	check( 'demo form, page and 4 workflows created', Object.values( ids ).every( Boolean ), JSON.stringify( ids ) );

	// Three sample people send the form through the real page.
	for ( const person of people ) {
		await page.goto( ids.pageLink, { waitUntil: 'load' } );
		const form = page.locator( '.leadloop-form-wrap' );
		await form.locator( '[name="text_1"]' ).fill( person.name );
		await form.locator( '[name="email_1"]' ).fill( person.email );
		await form.locator( '[name="tel_1"]' ).fill( person.phone );
		await form.locator( '[name="select_1"]' ).selectOption( { label: person.service } );
		await form.locator( '[name="number_1"]' ).fill( person.rooms );
		await form.locator( '[name="textarea_1"]' ).fill( person.note );
		await form.locator( 'button[type="submit"]' ).click();
		await page.waitForFunction( () => /Thank you/.test( document.querySelector( '.leadloop-form-wrap' ).innerText ), null, { timeout: 15000 } );
	}
	check( 'the form on the demo page accepts all three people', true );

	const sarah = await subjects( 'to:sarah.miller@example.com' );
	const james = await subjects( 'to:james.carter@example.com' );
	const sales = await subjects( 'to:sales@example.com' );
	check( 'Recipe 1: each person gets the thank-you email with their name', sarah.includes( 'Thanks for your request, Sarah Miller' ) && james.includes( 'Thanks for your request, James Carter' ) && sarah.length === before.sarah + 1, JSON.stringify( sarah ) );
	check( 'Recipe 3: the team is told only about requests above 300 (Sarah 600, Emily 660; not James 160)', sales.includes( 'Large request from Sarah Miller' ) && sales.includes( 'Large request from Emily Stone' ) && ! sales.includes( 'Large request from James Carter' ), JSON.stringify( sales ) );
	check( 'form notification goes to the address set in the form', sales.filter( ( subject ) => /^New quote request from/.test( subject ) ).length >= 3 );

	const stat = async ( workflowId ) => {
		await page.goto( admin( 'leadloop-workflows&activity=' + workflowId ), { waitUntil: 'load' } );
		const out = {};
		for ( const status of [ 'waiting', 'done', 'stopped', 'failed' ] ) {
			out[ status ] = ( await page.locator( '.leadloop-stat--' + status + ' .leadloop-stat__value' ).innerText() ).trim();
		}
		return JSON.stringify( out );
	};
	check( 'Recipe 1 activity: 3 finished', ( await stat( ids.one ) ) === '{"waiting":"0","done":"3","stopped":"0","failed":"0"}', await stat( ids.one ) );
	check( 'Recipe 2 activity: 3 people waiting 2 days for the reminder', ( await stat( ids.two ) ) === '{"waiting":"3","done":"0","stopped":"0","failed":"0"}', await stat( ids.two ) );
	check( 'Recipe 3 activity: 2 finished, 1 stopped at the condition', ( await stat( ids.three ) ) === '{"waiting":"0","done":"2","stopped":"1","failed":"0"}', await stat( ids.three ) );
	check( 'Recipe 4 is switched off and has not run', ( await stat( ids.four ) ) === '{"waiting":"0","done":"0","stopped":"0","failed":"0"}', await stat( ids.four ) );

	await page.goto( admin( 'leadloop-contacts' ), { waitUntil: 'load' } );
	const list = ( await page.locator( '.wp-list-table tbody' ).innerText() ).replace( /\s+/g, ' ' );
	check( 'contacts: 3 people, "new lead" on all, "big job" on the two large requests', ( await page.locator( '.wp-list-table tbody tr:not(.no-items)' ).count() ) === 3 && ( list.match( /new lead/g ) || [] ).length === 3 && ( list.match( /big job/g ) || [] ).length === 2, list );
	await page.goto( admin( 'leadloop-workflows&workflow=' + ids.four ), { waitUntil: 'load' } );
	check( 'Recipe 4 opens in the editor and shows what is still missing', /Add the web address/.test( await page.locator( '#leadloop-workflow' ).innerText() ) );
	check( 'no console or page errors', problems.length === 0, problems.join( ' | ' ) );

	console.log( results.join( '\n' ) );
	console.log( 'DEMO ' + JSON.stringify( ids ) );
	const failed = results.filter( ( line ) => line.startsWith( 'FAIL' ) ).length;
	console.log( failed ? '\n' + failed + ' FAILED' : '\nALL ' + results.length + ' PASSED' );
	await browser.close();
	process.exit( failed ? 1 : 0 );
} )().catch( ( error ) => { console.log( results.join( '\n' ) ); console.error( 'SCRIPT ERROR', error.message.split( '\n' ).slice( 0, 12 ).join( '\n' ) ); process.exit( 2 ); } );
