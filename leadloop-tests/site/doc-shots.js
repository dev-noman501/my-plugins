/**
 * Captures the documentation screenshots: creates neutral demo data, takes
 * element-only screenshots (no site chrome), then deletes the demo data.
 *
 * Usage: WP_PASS=... node doc-shots.js <output-dir>
 */
const fs = require( 'fs' );
const path = require( 'path' );
const { SITE, launch, login } = require( './lib' );

const outDir = process.argv[ 2 ];
const admin = ( query ) => SITE + '/wp-admin/admin.php?page=' + query;
const people = [
	{ name: 'Sarah Miller', email: 'sarah.miller@example.com', phone: '+1 555 010 1201', service: 'Deep clean', rooms: '4', note: 'Please come on a weekday morning.' },
	{ name: 'James Carter', email: 'james.carter@example.com', phone: '+1 555 010 1202', service: 'Standard clean', rooms: '2', note: '' },
	{ name: 'Emily Stone', email: 'emily.stone@example.com', phone: '+1 555 010 1203', service: 'Move-out clean', rooms: '3', note: 'Moving out at the end of the month.' },
];

( async () => {
	fs.mkdirSync( outDir, { recursive: true } );
	const { browser, page } = await launch( { width: 1360, height: 900 } );
	page.on( 'dialog', ( dialog ) => dialog.accept() );
	await login( page );

	// Removes everything that is not part of the plugin's own screen.
	const tidy = () => page.evaluate( () => {
		document.querySelectorAll( '.notice, .update-nag, #wpfooter, #wpadminbar, #adminmenumain' ).forEach( ( node ) => node.remove() );
		document.getElementById( 'wpcontent' ).style.marginLeft = '0';
		document.documentElement.style.paddingTop = '0';
		document.documentElement.classList.remove( 'wp-toolbar' );
		window.scrollTo( 0, 0 );
	} );
	const shot = async ( selector, name ) => {
		await page.waitForTimeout( 250 );
		await page.locator( selector ).first().screenshot( { path: path.join( outDir, name + '.png' ) } );
	};
	const open = async ( query ) => {
		await page.goto( admin( query ), { waitUntil: 'load' } );
		await tidy();
	};

	await page.goto( admin( 'leadloop-builder' ), { waitUntil: 'load' } );
	const nonce = await page.evaluate( () => window.leadloopBuilder.nonce );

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
				reply_enabled: true, reply_field: 'email_1', reply_subject: 'We received your quote request', reply_message: 'Hello {text_1},\n\nThank you for your request. Here is a copy of what you sent:\n\n{all_fields}',
				contact_enabled: true, contact_tags: 'new lead', contact_name_field: 'text_1', contact_email_field: 'email_1', contact_phone_field: 'tel_1',
			},
		} );
		const workflow = await post( 'leadloop/v1/workflows/0', {
			title: 'Welcome new leads', enabled: true, trigger: { type: 'form_submitted', form_id: form.id },
			steps: [
				{ id: 'welcome', type: 'send_email', to: 'contact', subject: 'Thanks for your request, {name}', message: 'Hello {name},\n\nWe received your quote request and will reply within one working day.\n\nYour estimate: {calculation_1}' },
				{ id: 'bigjob', type: 'condition', rule: 'field_greater', field_id: 'calculation_1', value: '300' },
				{ id: 'tag', type: 'add_tag', tags: 'big job' },
				{ id: 'pause', type: 'wait', amount: 2, unit: 'days' },
				{ id: 'followup', type: 'send_email', to: 'contact', subject: 'Any questions about your quote?', message: 'Hello {name},\n\nJust checking in. Reply to this email if you would like to book.' },
				{ id: 'crm', type: 'webhook', url: 'https://example.com/webhooks/new-lead' },
			],
		} );
		const demoPage = await post( 'wp/v2/pages', { title: 'Quote request demo', status: 'private', content: '<!-- wp:shortcode -->[leadloop id="' + form.id + '"]<!-- /wp:shortcode -->' } );
		return { formId: form.id, workflowId: workflow.id, pageId: demoPage.id, pageLink: demoPage.link };
	}, { nonce } );
	console.log( 'created', JSON.stringify( ids ) );

	try {
		// Front end: the form itself, filled in.
		await page.goto( ids.pageLink, { waitUntil: 'load' } );
		const formBox = page.locator( '.leadloop-form-wrap' );
		const fill = async ( person ) => {
			await formBox.locator( '[name="text_1"]' ).fill( person.name );
			await formBox.locator( '[name="email_1"]' ).fill( person.email );
			await formBox.locator( '[name="tel_1"]' ).fill( person.phone );
			await formBox.locator( '[name="select_1"]' ).selectOption( { label: person.service } );
			await formBox.locator( '[name="number_1"]' ).fill( person.rooms );
			await formBox.locator( '[name="textarea_1"]' ).fill( person.note );
		};
		const isolate = () => page.evaluate( () => {
			const wrap = document.querySelector( '.leadloop-form-wrap' );
			const stage = document.createElement( 'div' );
			stage.id = 'doc-stage';
			stage.style.cssText = 'position:absolute;top:0;left:0;z-index:999999;background:#ffffff;padding:32px;width:760px;box-sizing:border-box;';
			wrap.parentNode.insertBefore( stage, wrap );
			stage.appendChild( wrap );
		} );
		await isolate();
		await fill( people[ 0 ] );
		await shot( '#doc-stage', '07-form-on-page' );
		for ( const person of people ) {
			await fill( person );
			await formBox.locator( 'button[type="submit"]' ).click();
			await page.waitForFunction( () => /Thank you/.test( document.querySelector( '.leadloop-form-wrap' ).innerText ), null, { timeout: 15000 } );
			if ( person === people[ 0 ] ) {
				await shot( '#doc-stage', '08-form-success' );
			}
			await page.reload( { waitUntil: 'load' } );
			await isolate();
		}
		await formBox.locator( 'button[type="submit"]' ).click();
		await page.waitForFunction( () => /Get my quote/.test( document.querySelector( '.leadloop-form-wrap button[type="submit"]' ).innerText ) && Array.from( document.querySelectorAll( '.leadloop-form-wrap .leadloop-error' ) ).some( ( node ) => ! node.hidden && node.textContent.trim() ), null, { timeout: 15000 } );
		await shot( '#doc-stage', '09-form-validation' );

		// Forms list.
		await open( 'leadloop' );
		await page.evaluate( () => {
			document.querySelectorAll( '.leadloop-table tbody tr' ).forEach( ( row ) => {
				if ( ! /Quote request/.test( row.innerText ) ) {
					row.remove();
				}
			} );
		} );
		await shot( '.wrap.leadloop-admin', '01-forms-list' );

		// Builder.
		await open( 'leadloop-builder&form_id=' + ids.formId );
		await page.locator( '.llb-card[data-field-id="select_1"]' ).click();
		await shot( '#leadloop-builder', '02-builder-fields' );
		await page.locator( '.llb-card[data-field-id="calculation_1"]' ).click();
		await shot( '#leadloop-builder', '03-builder-calculation' );
		await page.locator( '#llb-tab-settings' ).click();
		await shot( '#leadloop-builder', '04-builder-settings' );
		await page.locator( '#llb-tab-emails' ).click();
		await shot( '#leadloop-builder', '05-builder-emails' );
		await page.locator( '#llb-tab-style' ).click();
		await shot( '#leadloop-builder', '06-builder-style' );

		// Submissions.
		await open( 'leadloop-submissions&form_id=' + ids.formId );
		await shot( '.wrap.leadloop-admin', '10-submissions' );
		const firstRow = page.locator( '.wp-list-table tbody tr' ).last();
		await Promise.all( [ page.waitForNavigation( { waitUntil: 'load' } ), page.evaluate( ( href ) => ( window.location.href = href ), await firstRow.locator( '.row-actions .view a' ).getAttribute( 'href' ) ) ] );
		await tidy();
		await page.evaluate( () => {
			document.querySelectorAll( '.leadloop-meta a' ).forEach( ( link ) => {
				if ( /quote-request-demo/.test( link.textContent ) ) {
					link.textContent = 'https://example.com/get-a-quote/';
				}
			} );
		} );
		await shot( '.wrap.leadloop-admin', '11-submission-detail' );

		// Contacts and tags.
		await open( 'leadloop-contacts' );
		await page.evaluate( () => {
			document.querySelectorAll( '.wp-list-table tbody tr' ).forEach( ( row ) => {
				if ( ! /555010120/.test( row.innerText.replace( /\s/g, '' ) ) ) {
					row.remove();
				}
			} );
		} );
		await shot( '.wrap.leadloop-admin', '12-contacts' );
		const contactHref = await page.locator( '.wp-list-table tbody tr', { hasText: 'Sarah Miller' } ).locator( 'a' ).first().getAttribute( 'href' );
		await page.goto( new URL( contactHref, SITE + '/wp-admin/' ).href, { waitUntil: 'load' } );
		await tidy();
		await shot( '.wrap.leadloop-admin', '13-contact-timeline' );
		await open( 'leadloop-tags' );
		await page.evaluate( () => {
			document.querySelectorAll( '.leadloop-table tbody tr' ).forEach( ( row ) => {
				if ( ! /new lead|big job/.test( row.innerText ) ) {
					row.remove();
				}
			} );
		} );
		await shot( '.wrap.leadloop-admin', '14-tags' );

		// Workflows.
		await open( 'leadloop-workflows' );
		await page.evaluate( () => {
			document.querySelectorAll( 'tr.leadloop-workflow-row' ).forEach( ( row ) => {
				if ( ! /Welcome new leads/.test( row.innerText ) ) {
					row.remove();
				}
			} );
		} );
		await shot( '.wrap.leadloop-admin', '15-workflows-list' );
		await open( 'leadloop-workflows&workflow=' + ids.workflowId );
		await page.setViewportSize( { width: 1360, height: 2200 } );
		await page.waitForTimeout( 300 );
		await shot( '#leadloop-workflow', '16-workflow-editor' );
		await page.locator( '.llw-step-item' ).first().locator( '.llw-step-toggle' ).click();
		await page.locator( '.llw-step.is-open .llw-merge-tags summary' ).click();
		await shot( '.llw-step.is-open', '17-workflow-email-step' );
		await page.locator( '.llw-step-item' ).nth( 1 ).locator( '.llw-step-toggle' ).click();
		await shot( '.llw-step.is-open', '18-workflow-condition-step' );
		await page.locator( '.llw-step-item' ).nth( 5 ).locator( '.llw-step-toggle' ).click();
		await shot( '.llw-step.is-open', '19-workflow-webhook-step' );
		await page.locator( '.llw-add-step' ).click();
		await shot( '.llw-menu', '20-workflow-add-step-menu' );
		await page.keyboard.press( 'Escape' );
		await page.setViewportSize( { width: 1360, height: 900 } );
		await open( 'leadloop-workflows&activity=' + ids.workflowId );
		await page.locator( 'details.leadloop-history summary' ).first().click();
		await shot( '.wrap.leadloop-admin', '21-workflow-activity' );
	} finally {
		// Delete the demo data.
		await page.goto( admin( 'leadloop-workflows' ), { waitUntil: 'load' } );
		const wfRows = page.locator( 'tr.leadloop-workflow-row', { hasText: 'Welcome new leads' } );
		while ( ( await wfRows.count() ) > 0 ) {
			await Promise.all( [ page.waitForURL( /leadloop_notice=workflow_deleted/ ), wfRows.first().locator( 'a.leadloop-danger' ).click() ] );
			await page.waitForLoadState( 'load' );
		}
		await page.goto( admin( 'leadloop-contacts&s=555010120' ), { waitUntil: 'load' } );
		const contactRows = page.locator( '.wp-list-table tbody tr:not(.no-items)' );
		const contactCount = await contactRows.count();
		if ( contactCount ) {
			await page.locator( '#cb-select-all-1' ).check();
			await page.locator( '#bulk-action-selector-top' ).selectOption( 'delete' );
			await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), page.locator( '#doaction' ).click() ] );
		}
		await page.goto( admin( 'leadloop-tags' ), { waitUntil: 'load' } );
		const tagRows = page.locator( '.leadloop-table tbody tr' ).filter( { hasText: /new lead|big job/ } );
		const tagCount = await tagRows.count();
		while ( ( await tagRows.count() ) > 0 ) {
			await Promise.all( [ page.waitForURL( /leadloop_notice=/ ), tagRows.first().locator( 'a.leadloop-danger' ).click() ] );
			await page.waitForLoadState( 'load' );
		}
		await page.goto( admin( 'leadloop' ), { waitUntil: 'load' } );
		const formRows = page.locator( '.leadloop-table tbody tr', { hasText: 'Quote request' } );
		const formCount = await formRows.count();
		while ( ( await formRows.count() ) > 0 ) {
			await Promise.all( [ page.waitForURL( /leadloop_notice=form_deleted/ ), formRows.first().locator( 'a.leadloop-danger' ).click() ] );
		}
		const pageDelete = await page.evaluate( async ( a ) => ( await fetch( '/wp-json/wp/v2/pages/' + a.pageId + '?force=true', { method: 'DELETE', credentials: 'same-origin', headers: { 'X-WP-Nonce': a.nonce } } ) ).status, { nonce, pageId: ids.pageId } );
		console.log( 'cleanup: contacts ' + contactCount + ', tags ' + tagCount + ', forms ' + formCount + ', page delete ' + pageDelete );
	}

	console.log( fs.readdirSync( outDir ).join( '\n' ) );
	await browser.close();
} )().catch( ( error ) => {
	console.error( 'SCRIPT ERROR', error.message.split( '\n' ).slice( 0, 12 ).join( '\n' ) );
	process.exit( 2 );
} );
