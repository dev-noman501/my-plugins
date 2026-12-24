/**
 * LeadLoop form builder: drag and drop field canvas with a settings panel.
 */
( function () {
	'use strict';

	var config = window.leadloopBuilder;
	var root = document.getElementById( 'leadloop-builder' );

	if ( ! config || ! root ) {
		return;
	}

	var __ = wp.i18n.__;
	var sprintf = wp.i18n.sprintf;

	// Style defaults come from the server so they are defined in one place.
	var STYLE_DEFAULTS = config.styleDefaults;

	// Field types whose value can be used inside a calculation formula.
	var FORMULA_SOURCE_TYPES = [ 'number', 'select', 'radio', 'checkbox', 'calculation' ];

	// Form settings that hold the id of a field.
	var FIELD_REFERENCE_SETTINGS = [ 'reply_field', 'contact_name_field', 'contact_email_field', 'contact_phone_field' ];

	// Contact details a form can fill, with the field type each one reads from.
	var CONTACT_DETAILS = [
		{ setting: 'contact_name_field', type: 'text' },
		{ setting: 'contact_email_field', type: 'email' },
		{ setting: 'contact_phone_field', type: 'tel' },
	];

	var MAX_PREVIEW_CHOICES = 5;
	var TOAST_DURATION = 3500;

	var ICON_PATHS = {
		text: 'M4 7V5h16v2M12 5v14M9 19h6',
		email: 'M3 6h18v12H3zM3 7l9 6 9-6',
		tel: 'M6 3h4l2 5-2.5 1.5a11 11 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z',
		number: 'M9 4L7 20M17 4l-2 16M4 9h17M3 15h17',
		textarea: 'M4 6h16M4 10h16M4 14h16M4 18h10',
		select: 'M3 6h18v12H3zM9 11l3 3 3-3',
		radio: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
		checkbox: 'M4 4h16v16H4zM8 12l3 3 5-6',
		date: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
		calculation: 'M5 3h14v18H5zM8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01',
		grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
		duplicate: 'M9 9h11v11H9zM5 15H4V4h11v1',
		trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
		check: 'M5 12l5 5 9-10',
		back: 'M15 5l-7 7 7 7',
		plus: 'M12 5v14M5 12h14',
		close: 'M6 6l12 12M18 6L6 18',
		up: 'M6 15l6-6 6 6',
		down: 'M6 9l6 6 6-6',
		alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
		pointer: 'M5 3l14 8-6 2-2 6z',
	};

	var state = {
		form: normalizeForm( cloneData( config.form ) ),
		selectedId: null,
		confirmDeleteId: null,
		activeTab: 'field',
		dirty: false,
		revision: 0,
		saveStatus: 'idle',
		mergeTarget: null,
		pendingFocus: null,
	};

	var TABS = [
		{ id: 'field', label: __( 'Field', 'leadloop' ), render: renderFieldTab },
		{ id: 'settings', label: __( 'Settings', 'leadloop' ), render: renderSettingsTab },
		{ id: 'emails', label: __( 'Emails', 'leadloop' ), render: renderEmailsTab },
		{ id: 'style', label: __( 'Style', 'leadloop' ), render: renderStyleTab },
	];

	// DOM nodes that are built once and updated afterwards.
	var refs = {};
	var controlCounter = 0;
	var toastTimer = 0;

	/* ---------------------------------------------------------------------
	 * DOM helpers
	 * ------------------------------------------------------------------- */

	/**
	 * Creates an element.
	 *
	 * @param {string} tag        Tag name.
	 * @param {Object} [props]    Properties or attributes; "class", "text" and "on" are shortcuts.
	 * @param {Array}  [children] Child nodes or strings; falsy entries are skipped.
	 * @return {HTMLElement} Element.
	 */
	function el( tag, props, children ) {
		var node = document.createElement( tag );

		Object.keys( props || {} ).forEach( function ( key ) {
			var value = props[ key ];

			if ( key === 'class' ) {
				node.className = value;
			} else if ( key === 'text' ) {
				node.textContent = value;
			} else if ( key === 'on' ) {
				Object.keys( value ).forEach( function ( eventName ) {
					node.addEventListener( eventName, value[ eventName ] );
				} );
			} else if ( key in node ) {
				node[ key ] = value;
			} else {
				node.setAttribute( key, value );
			}
		} );

		( children || [] ).forEach( function ( child ) {
			if ( child ) {
				node.appendChild( typeof child === 'string' ? document.createTextNode( child ) : child );
			}
		} );

		return node;
	}

	/**
	 * Creates a decorative line icon.
	 *
	 * @param {string} name Key of ICON_PATHS.
	 * @return {SVGElement} Icon.
	 */
	function icon( name ) {
		var namespace = 'http://www.w3.org/2000/svg';
		var svg = document.createElementNS( namespace, 'svg' );
		var path = document.createElementNS( namespace, 'path' );

		svg.setAttribute( 'viewBox', '0 0 24 24' );
		svg.setAttribute( 'class', 'llb-icon llb-icon--' + name );
		svg.setAttribute( 'aria-hidden', 'true' );
		svg.setAttribute( 'focusable', 'false' );
		path.setAttribute( 'd', ICON_PATHS[ name ] );
		svg.appendChild( path );

		return svg;
	}

	/**
	 * Creates a button that shows only an icon.
	 *
	 * @param {string}   iconName  Key of ICON_PATHS.
	 * @param {string}   label     Accessible label, also used as tooltip.
	 * @param {Function} onClick   Click handler.
	 * @param {string}   [variant] Extra class name.
	 * @return {HTMLButtonElement} Button.
	 */
	function iconButton( iconName, label, onClick, variant ) {
		return el(
			'button',
			{
				type: 'button',
				class: 'llb-icon-button' + ( variant ? ' ' + variant : '' ),
				title: label,
				'aria-label': label,
				on: { click: onClick },
			},
			[ icon( iconName ) ]
		);
	}

	function cloneData( data ) {
		return JSON.parse( JSON.stringify( data ) );
	}

	function nextControlId() {
		controlCounter += 1;
		return 'llb-control-' + controlCounter;
	}

	/**
	 * Inserts text at the caret of an input and notifies its listeners.
	 *
	 * @param {HTMLInputElement|HTMLTextAreaElement} input Target control.
	 * @param {string}                               text  Text to insert.
	 */
	function insertAtCursor( input, text ) {
		var start = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
		var end = typeof input.selectionEnd === 'number' ? input.selectionEnd : start;

		input.value = input.value.slice( 0, start ) + text + input.value.slice( end );
		input.focus();
		input.setSelectionRange( start + text.length, start + text.length );
		input.dispatchEvent( new Event( 'input', { bubbles: true } ) );
	}

	/**
	 * Copies text to the clipboard and reports the outcome in a toast.
	 *
	 * @param {string} text           Text to copy.
	 * @param {string} successMessage Message shown when copying worked.
	 */
	function copyText( text, successMessage ) {
		var failMessage = __( 'Copying failed. Please select the text and copy it manually.', 'leadloop' );

		function copyWithSelection() {
			var helper = el( 'textarea', { class: 'llb-copy-helper', value: text, readOnly: true } );
			var copied = false;

			root.appendChild( helper );
			helper.select();
			try {
				copied = document.execCommand( 'copy' );
			} catch ( error ) {
				copied = false;
			}
			root.removeChild( helper );
			showToast( copied ? successMessage : failMessage, copied ? 'success' : 'error' );
		}

		if ( navigator.clipboard && window.isSecureContext ) {
			navigator.clipboard.writeText( text ).then( function () {
				showToast( successMessage, 'success' );
			}, copyWithSelection );
		} else {
			copyWithSelection();
		}
	}

	/**
	 * Shows a short status message at the bottom of the screen.
	 *
	 * @param {string} message Message text.
	 * @param {string} variant "success" or "error".
	 */
	function showToast( message, variant ) {
		window.clearTimeout( toastTimer );
		refs.toast.textContent = message;
		refs.toast.className = 'llb-toast is-' + variant;
		refs.toast.hidden = false;
		toastTimer = window.setTimeout( function () {
			refs.toast.hidden = true;
		}, TOAST_DURATION );
	}

	/* ---------------------------------------------------------------------
	 * Form state
	 * ------------------------------------------------------------------- */

	/**
	 * Prepares form data received from the server for editing.
	 *
	 * The server stores an option's label as its value when no value was
	 * given; the editor shows those values as empty.
	 *
	 * @param {Object} form Form data.
	 * @return {Object} The same form, normalized.
	 */
	function normalizeForm( form ) {
		form.fields = Array.isArray( form.fields ) ? form.fields : [];
		form.fields.forEach( function ( field ) {
			( field.options || [] ).forEach( function ( option ) {
				if ( option.value === option.label ) {
					option.value = '';
				}
			} );
		} );

		return form;
	}

	function getField( fieldId ) {
		return state.form.fields.filter( function ( field ) {
			return field.id === fieldId;
		} )[ 0 ] || null;
	}

	function fieldIndex( fieldId ) {
		return state.form.fields.map( function ( field ) {
			return field.id;
		} ).indexOf( fieldId );
	}

	function typeLabel( type ) {
		return config.fieldTypes[ type ] ? config.fieldTypes[ type ].label : type;
	}

	function supports( field, setting ) {
		var type = config.fieldTypes[ field.type ];

		return !! type && type.supports.indexOf( setting ) !== -1;
	}

	function fieldTitle( field ) {
		return field.label || typeLabel( field.type );
	}

	/**
	 * Returns the lowest free id of the form "<type>_<n>".
	 *
	 * @param {string} type Field type.
	 * @return {string} Field id.
	 */
	function nextFieldId( type ) {
		var number = 1;

		while ( getField( type + '_' + number ) ) {
			number += 1;
		}

		return type + '_' + number;
	}

	/**
	 * Builds a new field with the defaults of its type.
	 *
	 * @param {string} type Field type.
	 * @return {Object} Field.
	 */
	function createField( type ) {
		var field = {
			id: nextFieldId( type ),
			type: type,
			label: typeLabel( type ),
			help: '',
			width: 'full',
		};

		if ( supports( field, 'required' ) ) {
			field.required = false;
		}
		if ( supports( field, 'placeholder' ) ) {
			field.placeholder = '';
		}
		if ( supports( field, 'default' ) ) {
			field.default = '';
		}
		if ( supports( field, 'range' ) ) {
			field.min = '';
			field.max = '';
		}
		if ( supports( field, 'options' ) ) {
			field.options = [ 1, 2, 3 ].map( function ( number ) {
				/* translators: %d: option number. */
				return { label: sprintf( __( 'Option %d', 'leadloop' ), number ), value: '' };
			} );
		}
		if ( supports( field, 'formula' ) ) {
			field.formula = '';
			field.decimals = 2;
			field.prefix = '';
		}

		return field;
	}

	/**
	 * Flags the form as changed.
	 */
	function markDirty() {
		state.dirty = true;
		state.revision += 1;
		if ( state.saveStatus !== 'saving' ) {
			state.saveStatus = 'idle';
		}
		updateSaveUi();
	}

	/**
	 * Adds a field of the given type and selects it.
	 *
	 * @param {string} type    Field type.
	 * @param {number} [index] Position; defaults to the end of the form.
	 */
	function addField( type, index ) {
		var field = createField( type );
		var position = typeof index === 'number' ? index : state.form.fields.length;

		state.form.fields.splice( position, 0, field );
		markDirty();
		selectField( field.id, true );
	}

	function duplicateField( fieldId ) {
		var index = fieldIndex( fieldId );
		var copy = cloneData( state.form.fields[ index ] );

		copy.id = nextFieldId( copy.type );
		state.form.fields.splice( index + 1, 0, copy );
		markDirty();
		selectField( copy.id, true );
	}

	function deleteField( fieldId ) {
		state.form.fields.splice( fieldIndex( fieldId ), 1 );
		state.confirmDeleteId = null;

		if ( state.selectedId === fieldId ) {
			state.selectedId = null;
		}
		// Settings that pointed at the deleted field go back to "not chosen".
		FIELD_REFERENCE_SETTINGS.forEach( function ( key ) {
			if ( state.form.settings[ key ] === fieldId ) {
				state.form.settings[ key ] = '';
			}
		} );

		markDirty();
		renderCanvas();
		renderPanel();
	}

	/**
	 * Moves a field to a new position.
	 *
	 * @param {number} fromIndex Current position.
	 * @param {number} toIndex   New position.
	 */
	function moveField( fromIndex, toIndex ) {
		var moved = state.form.fields.splice( fromIndex, 1 )[ 0 ];

		state.form.fields.splice( toIndex, 0, moved );
		markDirty();
		renderCanvas();
		renderPanel();
	}

	/**
	 * Selects a field and opens its settings.
	 *
	 * @param {string}  fieldId     Field id.
	 * @param {boolean} [focusCard] Whether to move keyboard focus to the card.
	 */
	function selectField( fieldId, focusCard ) {
		state.selectedId = fieldId;
		state.confirmDeleteId = null;
		state.activeTab = 'field';
		if ( focusCard ) {
			state.pendingFocus = { fieldId: fieldId, selector: null };
		}
		renderCanvas();
		renderPanel();
	}

	/**
	 * Changes one setting of a field and refreshes its preview.
	 *
	 * @param {Object} field Field.
	 * @param {string} key   Setting name.
	 * @param {*}      value New value.
	 */
	function changeField( field, key, value ) {
		field[ key ] = value;
		markDirty();
		renderCanvas();
	}

	function changeSetting( key, value ) {
		state.form.settings[ key ] = value;
		markDirty();
		renderCanvas();
	}

	function changeStyle( key, value ) {
		state.form.settings.style[ key ] = value;
		markDirty();
		renderCanvas();
	}

	/* ---------------------------------------------------------------------
	 * Formula checks
	 * ------------------------------------------------------------------- */

	/**
	 * Splits a formula into tokens. Mirrors LeadLoop_Calculator on the server.
	 *
	 * @param {string} formula Formula text.
	 * @return {Object|null} Tokens and referenced field ids, or null on an unknown character.
	 */
	function parseFormula( formula ) {
		var pattern = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|\{([a-z0-9_]*)\}|([-+*\/()]))/y;
		var tokens = [];
		var fieldIds = [];
		var match;

		while ( pattern.lastIndex < formula.length ) {
			if ( formula.slice( pattern.lastIndex ).trim() === '' ) {
				break;
			}
			match = pattern.exec( formula );
			if ( ! match ) {
				return null;
			}
			if ( match[ 3 ] !== undefined ) {
				tokens.push( match[ 3 ] );
			} else {
				tokens.push( 'value' );
				if ( match[ 2 ] !== undefined ) {
					fieldIds.push( match[ 2 ] );
				}
			}
		}

		return { tokens: tokens, fieldIds: fieldIds };
	}

	/**
	 * Checks that tokens form a valid arithmetic expression.
	 *
	 * @param {Array} tokens Tokens from parseFormula().
	 * @return {boolean} Whether the syntax is valid.
	 */
	function hasValidSyntax( tokens ) {
		var position = 0;

		function readExpression() {
			readTerm();
			while ( tokens[ position ] === '+' || tokens[ position ] === '-' ) {
				position += 1;
				readTerm();
			}
		}

		function readTerm() {
			readFactor();
			while ( tokens[ position ] === '*' || tokens[ position ] === '/' ) {
				position += 1;
				readFactor();
			}
		}

		function readFactor() {
			var token = tokens[ position ];

			position += 1;
			if ( token === 'value' ) {
				return;
			}
			if ( token === '-' || token === '+' ) {
				readFactor();
				return;
			}
			if ( token === '(' ) {
				readExpression();
				if ( tokens[ position ] !== ')' ) {
					throw new Error( 'Missing closing parenthesis.' );
				}
				position += 1;
				return;
			}
			throw new Error( 'Unexpected token.' );
		}

		try {
			readExpression();
			return position === tokens.length;
		} catch ( error ) {
			return false;
		}
	}

	/**
	 * Lists the fields a calculation may use: numeric fields placed above it.
	 *
	 * @param {Object} calculationField Calculation field.
	 * @return {Object[]} Fields.
	 */
	function formulaSources( calculationField ) {
		return state.form.fields.slice( 0, fieldIndex( calculationField.id ) ).filter( function ( field ) {
			return FORMULA_SOURCE_TYPES.indexOf( field.type ) !== -1;
		} );
	}

	/**
	 * Checks the formula of a calculation field.
	 *
	 * @param {Object} field Calculation field.
	 * @return {Object} Level ("empty", "ok", "warning" or "error") and message.
	 */
	function checkFormula( field ) {
		var formula = ( field.formula || '' ).trim();
		var parsed = parseFormula( formula );
		var ownIndex = fieldIndex( field.id );
		var unknownIds = [];
		var misplacedIds = [];

		if ( formula === '' ) {
			return { level: 'empty', message: __( 'Enter a formula to calculate a value.', 'leadloop' ) };
		}

		if ( ! parsed || ! hasValidSyntax( parsed.tokens ) ) {
			return { level: 'error', message: __( 'The formula has an error. Check the brackets, operators and field tags.', 'leadloop' ) };
		}

		parsed.fieldIds.forEach( function ( fieldId ) {
			var source = getField( fieldId );
			var tag = '{' + fieldId + '}';

			if ( ! source || FORMULA_SOURCE_TYPES.indexOf( source.type ) === -1 ) {
				unknownIds.push( tag );
			} else if ( fieldIndex( fieldId ) >= ownIndex ) {
				misplacedIds.push( tag );
			}
		} );

		if ( unknownIds.length ) {
			/* translators: %s: list of field tags. */
			return { level: 'error', message: sprintf( __( 'These tags do not match a number or choice field: %s', 'leadloop' ), unknownIds.join( ', ' ) ) };
		}

		if ( misplacedIds.length ) {
			/* translators: %s: list of field tags. */
			return { level: 'warning', message: sprintf( __( 'A calculation can only use fields placed above it. Move these above this field: %s', 'leadloop' ), misplacedIds.join( ', ' ) ) };
		}

		return { level: 'ok', message: __( 'Formula looks valid.', 'leadloop' ) };
	}

	/* ---------------------------------------------------------------------
	 * Top bar
	 * ------------------------------------------------------------------- */

	function buildTopbar() {
		refs.titleInput = el( 'input', {
			type: 'text',
			class: 'llb-title',
			value: state.form.title,
			placeholder: __( 'Form name', 'leadloop' ),
			'aria-label': __( 'Form name', 'leadloop' ),
			on: {
				input: function () {
					state.form.title = refs.titleInput.value;
					markDirty();
				},
			},
		} );

		refs.shortcode = el( 'div', { class: 'llb-shortcode' } );
		refs.saveStatus = el( 'span', { class: 'llb-save-status', role: 'status', 'aria-live': 'polite' } );
		refs.saveButton = el( 'button', { type: 'button', class: 'llb-button llb-button--primary llb-save', on: { click: saveForm } } );

		return el( 'header', { class: 'llb-topbar' }, [
			el( 'a', { class: 'llb-back', href: config.formsUrl, title: __( 'Back to all forms', 'leadloop' ), 'aria-label': __( 'Back to all forms', 'leadloop' ) }, [ icon( 'back' ) ] ),
			el( 'div', { class: 'llb-topbar-main' }, [
				refs.titleInput,
				el( 'div', { class: 'llb-caption' }, [
					el( 'span', { text: __( 'Add fields, adjust them on the right, then place the form on any page with its shortcode.', 'leadloop' ) } ),
					buildHelp(),
				] ),
			] ),
			el( 'div', { class: 'llb-topbar-actions' }, [ refs.shortcode, refs.saveStatus, refs.saveButton ] ),
		] );
	}

	function buildHelp() {
		var steps = [
			__( 'Click a field on the left, or drag it into your form.', 'leadloop' ),
			__( 'Click any field in the form to change its label, options and other settings.', 'leadloop' ),
			__( 'Press “Save form” when you are happy with it.', 'leadloop' ),
			__( 'Copy the shortcode and paste it into any page, post or widget where the form should appear.', 'leadloop' ),
		];

		refs.helpPopover = el( 'div', { class: 'llb-help-popover', id: 'llb-help-popover', role: 'dialog', 'aria-label': __( 'How the form builder works', 'leadloop' ), hidden: true }, [
			el( 'strong', { class: 'llb-help-title', text: __( 'How it works', 'leadloop' ) } ),
			el( 'ol', { class: 'llb-help-steps' }, steps.map( function ( step ) {
				return el( 'li', { text: step } );
			} ) ),
		] );

		refs.helpButton = el( 'button', {
			type: 'button',
			class: 'llb-help-button',
			text: '?',
			'aria-label': __( 'How does this work?', 'leadloop' ),
			'aria-expanded': 'false',
			'aria-controls': 'llb-help-popover',
			on: {
				click: function () {
					toggleHelp( refs.helpPopover.hidden );
				},
			},
		} );

		return el( 'span', { class: 'llb-help' }, [ refs.helpButton, refs.helpPopover ] );
	}

	function toggleHelp( open ) {
		refs.helpPopover.hidden = ! open;
		refs.helpButton.setAttribute( 'aria-expanded', open ? 'true' : 'false' );
	}

	/**
	 * Shows the shortcode once the form has been saved.
	 */
	function renderShortcode() {
		var shortcode = '[' + config.shortcodeTag + ' id="' + state.form.id + '"]';

		refs.shortcode.textContent = '';

		if ( ! state.form.id ) {
			refs.shortcode.appendChild( el( 'span', { class: 'llb-shortcode-hint', text: __( 'Save to get the shortcode', 'leadloop' ) } ) );
			return;
		}

		refs.shortcode.appendChild( el( 'code', { class: 'llb-shortcode-code', text: shortcode } ) );
		refs.shortcode.appendChild( el(
			'button',
			{
				type: 'button',
				class: 'llb-button llb-button--small',
				'aria-label': __( 'Copy shortcode', 'leadloop' ),
				on: {
					click: function () {
						copyText( shortcode, __( 'Shortcode copied. Paste it into any page.', 'leadloop' ) );
					},
				},
			},
			[ icon( 'duplicate' ), __( 'Copy', 'leadloop' ) ]
		) );
	}

	/**
	 * Reflects the save state in the status label and the save button.
	 */
	function updateSaveUi() {
		var labels = {
			saving: __( 'Saving…', 'leadloop' ),
			saved: __( 'All changes saved', 'leadloop' ),
			error: __( 'Not saved', 'leadloop' ),
			idle: state.dirty ? __( 'Unsaved changes', 'leadloop' ) : '',
		};
		var isSaving = state.saveStatus === 'saving';
		var modifier = state.saveStatus === 'idle' && state.dirty ? 'dirty' : state.saveStatus;

		refs.saveStatus.textContent = labels[ state.saveStatus ];
		refs.saveStatus.className = 'llb-save-status is-' + modifier;
		refs.saveButton.textContent = isSaving ? __( 'Saving…', 'leadloop' ) : __( 'Save form', 'leadloop' );
		refs.saveButton.disabled = isSaving;
	}

	/**
	 * Saves the form through the REST API.
	 */
	function saveForm() {
		var revisionAtSave = state.revision;
		var wasNew = ! state.form.id;

		if ( state.saveStatus === 'saving' ) {
			return;
		}

		state.saveStatus = 'saving';
		updateSaveUi();

		fetch( config.restUrl + 'forms/' + state.form.id, {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': config.nonce },
			body: JSON.stringify( {
				title: state.form.title,
				fields: state.form.fields,
				settings: state.form.settings,
			} ),
		} )
			.then( function ( response ) {
				return response.json().then( function ( body ) {
					if ( ! response.ok || ! body.form ) {
						throw new Error( body.message || __( 'The form could not be saved. Please try again.', 'leadloop' ) );
					}
					return body;
				} );
			} )
			.then( function ( body ) {
				applySavedForm( body, revisionAtSave );
				if ( wasNew ) {
					window.history.replaceState( null, '', config.builderUrl + '&form_id=' + body.id );
				}
				showToast( __( 'Form saved.', 'leadloop' ), 'success' );
			} )
			.catch( function ( error ) {
				state.saveStatus = 'error';
				updateSaveUi();
				showToast( error.message || __( 'The form could not be saved. Please try again.', 'leadloop' ), 'error' );
			} );
	}

	/**
	 * Applies the server response of a save.
	 *
	 * Edits made while the request was running are kept and stay unsaved.
	 *
	 * @param {Object} body           Response body: id and sanitized form.
	 * @param {number} revisionAtSave State revision when the save started.
	 */
	function applySavedForm( body, revisionAtSave ) {
		var selectedIndex = fieldIndex( state.selectedId );

		if ( state.revision === revisionAtSave ) {
			state.form = normalizeForm( body.form );
			state.selectedId = selectedIndex > -1 && state.form.fields[ selectedIndex ] ? state.form.fields[ selectedIndex ].id : null;
			state.dirty = false;
			state.saveStatus = 'saved';

			if ( refs.titleInput.value !== state.form.title ) {
				refs.titleInput.value = state.form.title;
			}
			renderCanvas();
			renderPanel();
		} else {
			state.form.id = body.id;
			state.saveStatus = 'idle';
		}

		renderShortcode();
		updateSaveUi();
	}

	/* ---------------------------------------------------------------------
	 * Palette
	 * ------------------------------------------------------------------- */

	function buildPalette() {
		refs.paletteList = el( 'div', { class: 'llb-palette-list' }, Object.keys( config.fieldTypes ).map( function ( type ) {
			return el(
				'button',
				{
					type: 'button',
					class: 'llb-palette-item',
					'data-field-type': type,
					/* translators: %s: field type name. */
					'aria-label': sprintf( __( 'Add a %s field', 'leadloop' ), typeLabel( type ) ),
				},
				[
					el( 'span', { class: 'llb-palette-icon' }, [ icon( type ) ] ),
					el( 'span', { class: 'llb-palette-label', text: typeLabel( type ) } ),
				]
			);
		} ) );

		// Delegated so the clones Sortable leaves in the palette keep working.
		refs.paletteList.addEventListener( 'click', function ( event ) {
			var item = event.target.closest( '.llb-palette-item' );

			if ( item ) {
				addField( item.getAttribute( 'data-field-type' ) );
			}
		} );

		return el( 'aside', { class: 'llb-palette llb-card-surface', 'aria-label': __( 'Field types', 'leadloop' ) }, [
			el( 'h2', { class: 'llb-section-title', text: __( 'Add a field', 'leadloop' ) } ),
			el( 'p', { class: 'llb-section-hint', text: __( 'Click a field or drag it into the form.', 'leadloop' ) } ),
			refs.paletteList,
		] );
	}

	/* ---------------------------------------------------------------------
	 * Canvas
	 * ------------------------------------------------------------------- */

	function buildCanvas() {
		refs.list = el( 'div', { class: 'llb-field-list' } );
		refs.emptyState = el( 'div', { class: 'llb-empty' }, [
			el( 'span', { class: 'llb-empty-icon' }, [ icon( 'plus' ) ] ),
			el( 'strong', { text: __( 'Your form is empty', 'leadloop' ) } ),
			el( 'span', { text: __( 'Drag a field here or click one on the left.', 'leadloop' ) } ),
		] );
		refs.submitPreview = el( 'button', {
			type: 'button',
			class: 'llb-submit-preview',
			title: __( 'Edit the button text', 'leadloop' ),
			on: {
				click: function () {
					state.activeTab = 'settings';
					renderPanel();
				},
			},
		} );
		refs.submitRow = el( 'div', { class: 'llb-submit-row' }, [ refs.submitPreview ] );
		refs.canvas = el( 'div', { class: 'llb-canvas llb-card-surface' }, [
			el( 'div', { class: 'llb-list-wrap' }, [ refs.list, refs.emptyState ] ),
			refs.submitRow,
		] );

		return el( 'section', { class: 'llb-canvas-column', 'aria-label': __( 'Form preview', 'leadloop' ) }, [ refs.canvas ] );
	}

	/**
	 * Redraws every field card and the submit button preview.
	 */
	function renderCanvas() {
		var fields = state.form.fields;
		var style = state.form.settings.style;
		var focus = state.pendingFocus;
		var target;

		refs.list.textContent = '';
		fields.forEach( function ( field, index ) {
			refs.list.appendChild( buildCard( field, index ) );
		} );

		refs.list.classList.toggle( 'is-empty', fields.length === 0 );
		refs.emptyState.hidden = fields.length > 0;
		refs.submitRow.hidden = fields.length === 0;
		refs.submitRow.classList.toggle( 'is-full', !! style.button_full );
		refs.submitPreview.textContent = state.form.settings.submit_label || __( 'Submit', 'leadloop' );

		refs.canvas.style.setProperty( '--llb-preview-accent', style.accent );
		refs.canvas.style.setProperty( '--llb-preview-button-text', style.button_text );
		refs.canvas.style.setProperty( '--llb-preview-label', style.label_color );
		refs.canvas.style.setProperty( '--llb-preview-text', style.text_color );
		refs.canvas.style.setProperty( '--llb-preview-input-bg', style.input_bg );
		refs.canvas.style.setProperty( '--llb-preview-border', style.border_color );
		refs.canvas.style.setProperty( '--llb-preview-radius', style.radius + 'px' );

		if ( focus ) {
			state.pendingFocus = null;
			target = refs.list.querySelector( '[data-field-id="' + focus.fieldId + '"]' );
			if ( target && focus.selector ) {
				// A disabled button cannot take focus, so fall back to the card itself.
				target = target.querySelector( focus.selector + ':not(:disabled)' ) || target;
			}
			if ( target ) {
				target.focus();
			}
		}
	}

	/**
	 * Builds the card of one field.
	 *
	 * @param {Object} field Field.
	 * @param {number} index Position in the form.
	 * @return {HTMLElement} Card.
	 */
	function buildCard( field, index ) {
		var isSelected = field.id === state.selectedId;
		var card = el( 'div', {
			class: 'llb-card llb-card--' + field.width + ( isSelected ? ' is-selected' : '' ),
			'data-field-id': field.id,
			tabindex: '0',
			'aria-current': isSelected ? 'true' : 'false',
			/* translators: 1: field label, 2: field type. */
			'aria-label': sprintf( __( '%1$s, %2$s field. Press Enter to edit.', 'leadloop' ), fieldTitle( field ), typeLabel( field.type ) ),
		} );

		card.appendChild( state.confirmDeleteId === field.id ? buildDeleteConfirm( field ) : buildCardHead( field, index ) );
		card.appendChild( buildPreview( field ) );

		card.addEventListener( 'click', function ( event ) {
			if ( ! event.target.closest( 'button' ) && state.selectedId !== field.id ) {
				selectField( field.id, false );
			}
		} );
		card.addEventListener( 'keydown', function ( event ) {
			if ( event.target === card && ( event.key === 'Enter' || event.key === ' ' ) ) {
				event.preventDefault();
				selectField( field.id, true );
			}
		} );

		return card;
	}

	function buildCardHead( field, index ) {
		var lastIndex = state.form.fields.length - 1;
		var moveUp = iconButton( 'up', __( 'Move up', 'leadloop' ), function () {
			state.pendingFocus = { fieldId: field.id, selector: '.llb-move-up' };
			moveField( index, index - 1 );
		}, 'llb-move-up' );
		var moveDown = iconButton( 'down', __( 'Move down', 'leadloop' ), function () {
			state.pendingFocus = { fieldId: field.id, selector: '.llb-move-down' };
			moveField( index, index + 1 );
		}, 'llb-move-down' );

		moveUp.disabled = index === 0;
		moveDown.disabled = index === lastIndex;

		return el( 'div', { class: 'llb-card-head' }, [
			el( 'span', { class: 'llb-grip', title: __( 'Drag to reorder', 'leadloop' ) }, [ icon( 'grip' ) ] ),
			el( 'span', { class: 'llb-badge', text: typeLabel( field.type ) } ),
			el( 'span', { class: 'llb-card-actions' }, [
				moveUp,
				moveDown,
				iconButton( 'duplicate', __( 'Duplicate field', 'leadloop' ), function () {
					duplicateField( field.id );
				} ),
				iconButton( 'trash', __( 'Delete field', 'leadloop' ), function () {
					state.confirmDeleteId = field.id;
					state.pendingFocus = { fieldId: field.id, selector: '.llb-confirm-cancel' };
					renderCanvas();
				}, 'llb-icon-button--danger' ),
			] ),
		] );
	}

	function buildDeleteConfirm( field ) {
		return el( 'div', { class: 'llb-card-head llb-card-confirm' }, [
			el( 'span', { class: 'llb-confirm-text', text: __( 'Delete this field?', 'leadloop' ) } ),
			el( 'span', { class: 'llb-card-actions' }, [
				el( 'button', {
					type: 'button',
					class: 'llb-button llb-button--small llb-confirm-cancel',
					text: __( 'Cancel', 'leadloop' ),
					on: {
						click: function () {
							state.confirmDeleteId = null;
							state.pendingFocus = { fieldId: field.id, selector: null };
							renderCanvas();
						},
					},
				} ),
				el( 'button', {
					type: 'button',
					class: 'llb-button llb-button--small llb-button--danger',
					text: __( 'Delete', 'leadloop' ),
					on: {
						click: function () {
							deleteField( field.id );
						},
					},
				} ),
			] ),
		] );
	}

	/**
	 * Builds the non-interactive preview of a field.
	 *
	 * @param {Object} field Field.
	 * @return {HTMLElement} Preview.
	 */
	function buildPreview( field ) {
		var label = el( 'div', { class: 'llb-preview-label' }, [
			field.label ? field.label : el( 'em', { text: __( 'No label', 'leadloop' ) } ),
			field.required ? el( 'span', { class: 'llb-preview-required', text: ' *' } ) : null,
		] );

		return el( 'div', { class: 'llb-preview' }, [
			label,
			buildPreviewControl( field ),
			field.help ? el( 'p', { class: 'llb-preview-help', text: field.help } ) : null,
		] );
	}

	function buildPreviewControl( field ) {
		var inputProps = { class: 'llb-preview-input', disabled: true, tabIndex: -1, placeholder: field.placeholder || '' };

		switch ( field.type ) {
			case 'textarea':
				return el( 'textarea', Object.assign( { rows: 3 }, inputProps ) );

			case 'select':
				return el( 'select', { class: 'llb-preview-input', disabled: true, tabIndex: -1 }, [
					el( 'option', { text: field.placeholder || __( 'Select…', 'leadloop' ) } ),
				] );

			case 'radio':
			case 'checkbox':
				return buildPreviewChoices( field );

			case 'calculation':
				return el( 'div', { class: 'llb-preview-calculation' }, [
					el( 'strong', { text: ( field.prefix || '' ) + ( 0 ).toFixed( field.decimals ) } ),
					el( 'code', { text: field.formula || __( 'No formula yet', 'leadloop' ) } ),
				] );

			case 'number':
			case 'text':
				return el( 'input', Object.assign( { type: 'text', value: field.default || '' }, inputProps ) );

			default:
				return el( 'input', Object.assign( { type: field.type }, inputProps ) );
		}
	}

	function buildPreviewChoices( field ) {
		var options = field.options || [];
		var hiddenCount = options.length - MAX_PREVIEW_CHOICES;
		var choices = options.slice( 0, MAX_PREVIEW_CHOICES ).map( function ( option ) {
			return el( 'span', { class: 'llb-preview-choice' }, [
				el( 'input', { type: field.type, disabled: true, tabIndex: -1 } ),
				el( 'span', { text: option.label } ),
			] );
		} );

		if ( ! options.length ) {
			choices.push( el( 'em', { class: 'llb-preview-muted', text: __( 'No options yet', 'leadloop' ) } ) );
		}
		if ( hiddenCount > 0 ) {
			/* translators: %d: number of options not shown. */
			choices.push( el( 'span', { class: 'llb-preview-muted', text: sprintf( __( '+ %d more', 'leadloop' ), hiddenCount ) } ) );
		}

		return el( 'div', { class: 'llb-preview-choices' }, choices );
	}

	/**
	 * Makes the canvas sortable and lets palette items be dropped into it.
	 */
	function initSorting() {
		var shared = {
			animation: 160,
			forceFallback: true,
			fallbackTolerance: 4,
			ghostClass: 'llb-ghost',
			chosenClass: 'llb-chosen',
			dragClass: 'llb-drag',
		};

		window.Sortable.create( refs.paletteList, Object.assign( {
			group: { name: 'leadloop-fields', pull: 'clone', put: false },
			sort: false,
		}, shared ) );

		window.Sortable.create( refs.list, Object.assign( {
			group: { name: 'leadloop-fields' },
			filter: 'button',
			preventOnFilter: false,
			onAdd: function ( event ) {
				var type = event.item.getAttribute( 'data-field-type' );

				event.item.parentNode.removeChild( event.item );
				addField( type, event.newIndex );
			},
			onUpdate: function ( event ) {
				moveField( event.oldIndex, event.newIndex );
			},
		}, shared ) );
	}

	/* ---------------------------------------------------------------------
	 * Settings panel: shared controls
	 * ------------------------------------------------------------------- */

	/**
	 * Wraps a control with its label and optional help text.
	 *
	 * @param {string}      labelText  Label.
	 * @param {HTMLElement} control    Input, select or textarea.
	 * @param {string}      [helpText] Help text below the control.
	 * @return {HTMLElement} Wrapper.
	 */
	function labelled( labelText, control, helpText ) {
		var input = control.matches( 'input, select, textarea' ) ? control : control.querySelector( '.llb-input' );

		input.id = nextControlId();

		return el( 'div', { class: 'llb-control' }, [
			el( 'label', { class: 'llb-control-label', for: input.id, text: labelText } ),
			control,
			helpText ? el( 'p', { class: 'llb-control-help', text: helpText } ) : null,
		] );
	}

	function textInput( value, onInput, props ) {
		var input = el( 'input', Object.assign( { type: 'text', class: 'llb-input', value: value === undefined || value === null ? '' : value }, props || {} ) );

		input.addEventListener( 'input', function () {
			onInput( input.value );
		} );

		return input;
	}

	function textArea( value, onInput, props ) {
		var input = el( 'textarea', Object.assign( { class: 'llb-input llb-textarea', rows: 4, value: value || '' }, props || {} ) );

		input.addEventListener( 'input', function () {
			onInput( input.value );
		} );

		return input;
	}

	function selectInput( choices, value, onChange ) {
		var select = el( 'select', { class: 'llb-input llb-select' }, choices.map( function ( choice ) {
			return el( 'option', { value: choice.value, text: choice.label, selected: String( choice.value ) === String( value ) } );
		} ) );

		select.addEventListener( 'change', function () {
			onChange( select.value );
		} );

		return select;
	}

	/**
	 * Builds an on/off switch.
	 *
	 * @param {string}   labelText  Label.
	 * @param {boolean}  checked    Current state.
	 * @param {Function} onChange   Called with the new state.
	 * @param {string}   [helpText] Help text below the switch.
	 * @return {HTMLElement} Switch.
	 */
	function toggle( labelText, checked, onChange, helpText ) {
		var input = el( 'input', { type: 'checkbox', class: 'llb-toggle-input', checked: !! checked } );

		input.addEventListener( 'change', function () {
			onChange( input.checked );
		} );

		return el( 'div', { class: 'llb-control' }, [
			el( 'label', { class: 'llb-toggle' }, [
				input,
				el( 'span', { class: 'llb-toggle-track', 'aria-hidden': 'true' } ),
				el( 'span', { class: 'llb-toggle-label', text: labelText } ),
			] ),
			helpText ? el( 'p', { class: 'llb-control-help', text: helpText } ) : null,
		] );
	}

	/**
	 * Builds a segmented choice made of radio buttons.
	 *
	 * @param {string}   labelText Group label.
	 * @param {Object[]} choices   Value and label of each segment.
	 * @param {string}   value     Selected value.
	 * @param {Function} onChange  Called with the new value.
	 * @return {HTMLElement} Fieldset.
	 */
	function segmented( labelText, choices, value, onChange ) {
		var groupName = nextControlId();

		return el( 'fieldset', { class: 'llb-control llb-segmented' }, [
			el( 'legend', { class: 'llb-control-label', text: labelText } ),
			el( 'div', { class: 'llb-segmented-options' }, choices.map( function ( choice ) {
				var input = el( 'input', { type: 'radio', name: groupName, value: choice.value, checked: choice.value === value } );

				input.addEventListener( 'change', function () {
					onChange( choice.value );
				} );

				return el( 'label', { class: 'llb-segment' }, [ input, el( 'span', { text: choice.label } ) ] );
			} ) ),
		] );
	}

	function panelSection( title, children ) {
		return el( 'div', { class: 'llb-panel-section' }, [ el( 'h3', { class: 'llb-panel-heading', text: title } ) ].concat( children ) );
	}

	function notice( message, level ) {
		return el( 'p', { class: 'llb-notice is-' + level }, [ icon( level === 'ok' ? 'check' : 'alert' ), el( 'span', { text: message } ) ] );
	}

	/* ---------------------------------------------------------------------
	 * Settings panel: tabs
	 * ------------------------------------------------------------------- */

	function buildPanel() {
		refs.tabButtons = {};
		refs.tabPanel = el( 'div', { class: 'llb-tabpanel', id: 'llb-tabpanel', role: 'tabpanel', tabindex: '0' } );

		var tabList = el( 'div', { class: 'llb-tabs', role: 'tablist', 'aria-label': __( 'Form settings', 'leadloop' ) }, TABS.map( function ( tab, index ) {
			var button = el( 'button', {
				type: 'button',
				class: 'llb-tab',
				id: 'llb-tab-' + tab.id,
				role: 'tab',
				text: tab.label,
				'aria-controls': 'llb-tabpanel',
				on: {
					click: function () {
						activateTab( tab.id, false );
					},
					keydown: function ( event ) {
						var step = { ArrowRight: 1, ArrowLeft: -1 }[ event.key ];

						if ( step ) {
							event.preventDefault();
							activateTab( TABS[ ( index + step + TABS.length ) % TABS.length ].id, true );
						}
					},
				},
			} );

			refs.tabButtons[ tab.id ] = button;
			return button;
		} ) );

		return el( 'aside', { class: 'llb-panel llb-card-surface', 'aria-label': __( 'Settings', 'leadloop' ) }, [ tabList, refs.tabPanel ] );
	}

	function activateTab( tabId, focusTab ) {
		state.activeTab = tabId;
		renderPanel();
		if ( focusTab ) {
			refs.tabButtons[ tabId ].focus();
		}
	}

	/**
	 * Redraws the tab buttons and the active tab's content.
	 */
	function renderPanel() {
		TABS.forEach( function ( tab ) {
			var isActive = tab.id === state.activeTab;

			refs.tabButtons[ tab.id ].classList.toggle( 'is-active', isActive );
			refs.tabButtons[ tab.id ].setAttribute( 'aria-selected', isActive ? 'true' : 'false' );
			refs.tabButtons[ tab.id ].setAttribute( 'tabindex', isActive ? '0' : '-1' );

			if ( isActive ) {
				refs.tabPanel.textContent = '';
				refs.tabPanel.setAttribute( 'aria-labelledby', 'llb-tab-' + tab.id );
				tab.render( refs.tabPanel );
			}
		} );
	}

	/* ---------------------------------------------------------------------
	 * Field tab
	 * ------------------------------------------------------------------- */

	function renderFieldTab( panel ) {
		var field = getField( state.selectedId );

		if ( ! field ) {
			panel.appendChild( el( 'div', { class: 'llb-panel-empty' }, [
				el( 'span', { class: 'llb-empty-icon' }, [ icon( 'pointer' ) ] ),
				el( 'strong', { text: __( 'Select a field to edit it', 'leadloop' ) } ),
				el( 'span', { text: __( 'Click any field in your form and its settings will appear here.', 'leadloop' ) } ),
			] ) );
			return;
		}

		panel.appendChild( el( 'div', { class: 'llb-field-summary' }, [
			el( 'span', { class: 'llb-palette-icon' }, [ icon( field.type ) ] ),
			el( 'strong', { text: typeLabel( field.type ) } ),
		] ) );

		panel.appendChild( labelled( __( 'Label', 'leadloop' ), textInput( field.label, function ( value ) {
			changeField( field, 'label', value );
		} ) ) );

		if ( supports( field, 'placeholder' ) ) {
			panel.appendChild( labelled( __( 'Placeholder', 'leadloop' ), textInput( field.placeholder, function ( value ) {
				changeField( field, 'placeholder', value );
			} ), __( 'Light example text shown inside the empty field.', 'leadloop' ) ) );
		}

		panel.appendChild( labelled( __( 'Help text', 'leadloop' ), textInput( field.help, function ( value ) {
			changeField( field, 'help', value );
		} ), __( 'A short hint shown below the field.', 'leadloop' ) ) );

		if ( supports( field, 'required' ) ) {
			panel.appendChild( toggle( __( 'Required', 'leadloop' ), field.required, function ( checked ) {
				changeField( field, 'required', checked );
			}, __( 'Visitors must fill in this field.', 'leadloop' ) ) );
		}

		panel.appendChild( segmented(
			__( 'Width', 'leadloop' ),
			[
				{ value: 'full', label: __( 'Full', 'leadloop' ) },
				{ value: 'half', label: __( 'Half', 'leadloop' ) },
			],
			field.width,
			function ( value ) {
				changeField( field, 'width', value );
			}
		) );

		if ( supports( field, 'default' ) ) {
			panel.appendChild( labelled( __( 'Default value', 'leadloop' ), textInput( field.default, function ( value ) {
				changeField( field, 'default', value );
			}, field.type === 'number' ? { type: 'number', step: 'any' } : {} ) ) );
		}

		if ( supports( field, 'range' ) ) {
			panel.appendChild( el( 'div', { class: 'llb-control-row' }, [
				labelled( __( 'Minimum', 'leadloop' ), textInput( field.min, function ( value ) {
					changeField( field, 'min', value );
				}, { type: 'number', step: 'any' } ) ),
				labelled( __( 'Maximum', 'leadloop' ), textInput( field.max, function ( value ) {
					changeField( field, 'max', value );
				}, { type: 'number', step: 'any' } ) ),
			] ) );
		}

		if ( supports( field, 'options' ) ) {
			panel.appendChild( buildOptionsEditor( field ) );
		}

		if ( supports( field, 'formula' ) ) {
			buildFormulaControls( field ).forEach( function ( control ) {
				panel.appendChild( control );
			} );
		}

		panel.appendChild( el( 'div', { class: 'llb-field-id' }, [
			el( 'span', { class: 'llb-control-label', text: __( 'Field ID (used in formulas and email tags)', 'leadloop' ) } ),
			el( 'code', { text: '{' + field.id + '}' } ),
		] ) );
	}

	/**
	 * Builds the list editor for the options of a choice field.
	 *
	 * @param {Object} field Choice field.
	 * @return {HTMLElement} Editor.
	 */
	function buildOptionsEditor( field ) {
		var rows = field.options.map( function ( option, index ) {
			return el( 'div', { class: 'llb-option-row' }, [
				textInput( option.label, function ( value ) {
					option.label = value;
					markDirty();
					renderCanvas();
				}, {
					class: 'llb-input llb-option-label',
					placeholder: __( 'Option label', 'leadloop' ),
					/* translators: %d: option number. */
					'aria-label': sprintf( __( 'Option %d label', 'leadloop' ), index + 1 ),
				} ),
				textInput( option.value, function ( value ) {
					option.value = value;
					markDirty();
				}, {
					type: 'number',
					step: 'any',
					class: 'llb-input llb-option-value',
					placeholder: '0',
					/* translators: %d: option number. */
					'aria-label': sprintf( __( 'Option %d value for calculations', 'leadloop' ), index + 1 ),
				} ),
				iconButton( 'close', __( 'Remove option', 'leadloop' ), function () {
					field.options.splice( index, 1 );
					markDirty();
					renderCanvas();
					renderPanel();
				}, 'llb-icon-button--danger' ),
			] );
		} );

		var addButton = el(
			'button',
			{
				type: 'button',
				class: 'llb-button llb-button--small llb-add-option',
				on: {
					click: function () {
						/* translators: %d: option number. */
						field.options.push( { label: sprintf( __( 'Option %d', 'leadloop' ), field.options.length + 1 ), value: '' } );
						markDirty();
						renderCanvas();
						renderPanel();
						focusLastOption();
					},
				},
			},
			[ icon( 'plus' ), __( 'Add option', 'leadloop' ) ]
		);

		return el( 'div', { class: 'llb-control llb-options' }, [
			el( 'div', { class: 'llb-options-head' }, [
				el( 'span', { class: 'llb-control-label', text: __( 'Options', 'leadloop' ) } ),
				el( 'span', { class: 'llb-options-value-title', text: __( 'Value', 'leadloop' ) } ),
			] ),
			el( 'div', { class: 'llb-option-rows' }, rows ),
			addButton,
			el( 'p', { class: 'llb-control-help', text: __( 'The value is optional. Enter a number only if a Calculation field should use this option, for example a price.', 'leadloop' ) } ),
		] );
	}

	function focusLastOption() {
		var labels = refs.tabPanel.querySelectorAll( '.llb-option-label' );

		if ( labels.length ) {
			labels[ labels.length - 1 ].focus();
			labels[ labels.length - 1 ].select();
		}
	}

	/**
	 * Builds the formula editor of a calculation field.
	 *
	 * @param {Object} field Calculation field.
	 * @return {HTMLElement[]} Controls.
	 */
	function buildFormulaControls( field ) {
		var sources = formulaSources( field );
		var status = el( 'div', { class: 'llb-formula-status', 'aria-live': 'polite' } );
		var formulaInput = textArea( field.formula, function ( value ) {
			field.formula = value;
			markDirty();
			renderCanvas();
			showFormulaStatus();
		}, { class: 'llb-input llb-textarea llb-formula', rows: 3, spellcheck: false, placeholder: '{number_1} * 25 + 10' } );

		function showFormulaStatus() {
			var result = checkFormula( field );

			status.textContent = '';
			status.appendChild( notice( result.message, result.level === 'empty' ? 'info' : result.level ) );
		}

		function chip( text, title ) {
			return el( 'button', {
				type: 'button',
				class: 'llb-chip',
				text: text,
				title: title,
				on: {
					click: function () {
						insertAtCursor( formulaInput, text );
					},
				},
			} );
		}

		var fieldChips = sources.map( function ( source ) {
			/* translators: %s: field label. */
			var chipButton = chip( '{' + source.id + '}', sprintf( __( 'Insert “%s”', 'leadloop' ), fieldTitle( source ) ) );

			chipButton.textContent = '';
			chipButton.appendChild( el( 'span', { text: fieldTitle( source ) } ) );
			chipButton.appendChild( el( 'code', { text: '{' + source.id + '}' } ) );
			chipButton.classList.add( 'llb-chip--field' );
			return chipButton;
		} );

		var operatorChips = [ '+', '-', '*', '/', '(', ')' ].map( function ( operator ) {
			/* translators: %s: operator symbol. */
			var chipButton = chip( ' ' + operator + ' ', sprintf( __( 'Insert %s', 'leadloop' ), operator ) );

			chipButton.textContent = operator;
			chipButton.classList.add( 'llb-chip--operator' );
			return chipButton;
		} );

		showFormulaStatus();

		return [
			labelled( __( 'Formula', 'leadloop' ), formulaInput, __( 'Example: {number_1} * 25 + 10 multiplies a number field by 25 and adds 10.', 'leadloop' ) ),
			status,
			el( 'div', { class: 'llb-control' }, [
				el( 'span', { class: 'llb-control-label', text: __( 'Insert a field', 'leadloop' ) } ),
				fieldChips.length
					? el( 'div', { class: 'llb-chips' }, fieldChips )
					: el( 'p', { class: 'llb-control-help', text: __( 'Add a Number, Dropdown, Single Choice or Checkboxes field above this one to use it in the formula.', 'leadloop' ) } ),
				el( 'div', { class: 'llb-chips llb-chips--operators' }, operatorChips ),
			] ),
			el( 'div', { class: 'llb-control-row' }, [
				labelled( __( 'Decimals', 'leadloop' ), selectInput(
					[ 0, 1, 2, 3, 4 ].map( function ( count ) {
						return { value: count, label: String( count ) };
					} ),
					field.decimals,
					function ( value ) {
						changeField( field, 'decimals', parseInt( value, 10 ) );
					}
				) ),
				labelled( __( 'Prefix', 'leadloop' ), textInput( field.prefix, function ( value ) {
					changeField( field, 'prefix', value );
				}, { placeholder: '$' } ) ),
			] ),
		];
	}

	/* ---------------------------------------------------------------------
	 * Settings tab
	 * ------------------------------------------------------------------- */

	function renderSettingsTab( panel ) {
		var settings = state.form.settings;

		panel.appendChild( panelSection( __( 'Submit button', 'leadloop' ), [
			labelled( __( 'Button text', 'leadloop' ), textInput( settings.submit_label, function ( value ) {
				changeSetting( 'submit_label', value );
			} ) ),
		] ) );

		panel.appendChild( panelSection( __( 'After submitting', 'leadloop' ), [
			labelled( __( 'Success message', 'leadloop' ), textArea( settings.success_message, function ( value ) {
				changeSetting( 'success_message', value );
			} ), __( 'Shown in place of the form once it has been sent.', 'leadloop' ) ),
		] ) );

		panel.appendChild( panelSection( __( 'Contacts', 'leadloop' ), buildContactControls( settings ) ) );
	}

	/**
	 * Builds the controls that decide how a submission becomes a contact.
	 *
	 * @param {Object} settings Form settings.
	 * @return {HTMLElement[]} Controls.
	 */
	function buildContactControls( settings ) {
		var detailLabels = {
			contact_name_field: __( 'Name comes from', 'leadloop' ),
			contact_email_field: __( 'Email comes from', 'leadloop' ),
			contact_phone_field: __( 'Phone comes from', 'leadloop' ),
		};
		var controls = [
			toggle( __( 'Save people who submit as contacts', 'leadloop' ), settings.contact_enabled, function ( checked ) {
				changeSetting( 'contact_enabled', checked );
				renderPanel();
			}, __( 'Returning people are recognised by their email address, or by phone number when there is no email.', 'leadloop' ) ),
		];
		var hasIdentifier = state.form.fields.some( function ( field ) {
			return field.type === 'email' || field.type === 'tel';
		} );

		if ( ! settings.contact_enabled ) {
			return controls;
		}

		if ( ! hasIdentifier ) {
			controls.push( notice( __( 'This form has no Email or Phone field yet. Add one so a contact can be saved.', 'leadloop' ), 'warning' ) );
		}

		controls.push( labelled( __( 'Tags to add', 'leadloop' ), textInput( settings.contact_tags, function ( value ) {
			changeSetting( 'contact_tags', value );
		}, { placeholder: __( 'new lead, website', 'leadloop' ) } ), __( 'Optional. Separate tags with commas. They are put on the contact each time this form is submitted.', 'leadloop' ) ) );

		// A choice is only worth showing when the form has more than one field of that type.
		CONTACT_DETAILS.forEach( function ( detail ) {
			var candidates = state.form.fields.filter( function ( field ) {
				return field.type === detail.type;
			} );

			if ( candidates.length < 2 ) {
				return;
			}

			controls.push( labelled( detailLabels[ detail.setting ], selectInput(
				[ { value: '', label: sprintf(
					/* translators: %s: field label. */
					__( 'Automatic (%s)', 'leadloop' ),
					fieldTitle( candidates[ 0 ] )
				) } ].concat( candidates.map( function ( field ) {
					return { value: field.id, label: fieldTitle( field ) };
				} ) ),
				settings[ detail.setting ],
				function ( value ) {
					changeSetting( detail.setting, value );
				}
			) ) );
		} );

		return controls;
	}

	/* ---------------------------------------------------------------------
	 * Emails tab
	 * ------------------------------------------------------------------- */

	/**
	 * Remembers the last focused email text control as the merge tag target.
	 *
	 * @param {HTMLElement} input Subject or message control.
	 * @return {HTMLElement} The same control.
	 */
	function mergeTagTarget( input ) {
		input.addEventListener( 'focus', function () {
			state.mergeTarget = input;
		} );

		return input;
	}

	function renderEmailsTab( panel ) {
		var settings = state.form.settings;
		var emailFields = state.form.fields.filter( function ( field ) {
			return field.type === 'email';
		} );
		var notifyControls = [
			toggle( __( 'Email me each submission', 'leadloop' ), settings.notify_enabled, function ( checked ) {
				changeSetting( 'notify_enabled', checked );
				renderPanel();
			} ),
		];
		var replyControls = [
			toggle( __( 'Send a confirmation email to the visitor', 'leadloop' ), settings.reply_enabled, function ( checked ) {
				if ( checked && ! settings.reply_field && emailFields.length ) {
					settings.reply_field = emailFields[ 0 ].id;
				}
				changeSetting( 'reply_enabled', checked );
				renderPanel();
			} ),
		];

		state.mergeTarget = null;

		if ( settings.notify_enabled ) {
			notifyControls.push(
				labelled( __( 'Send to', 'leadloop' ), textInput( settings.notify_to, function ( value ) {
					changeSetting( 'notify_to', value );
				}, { placeholder: config.adminEmail } ), __( 'Leave empty to use the site admin email. Separate several addresses with commas.', 'leadloop' ) ),
				labelled( __( 'Subject', 'leadloop' ), mergeTagTarget( textInput( settings.notify_subject, function ( value ) {
					changeSetting( 'notify_subject', value );
				} ) ) )
			);
		}

		if ( settings.reply_enabled ) {
			if ( emailFields.length ) {
				replyControls.push( labelled(
					__( 'Send it to the address in', 'leadloop' ),
					selectInput(
						[ { value: '', label: __( 'Select an email field', 'leadloop' ) } ].concat( emailFields.map( function ( field ) {
							return { value: field.id, label: fieldTitle( field ) + ' {' + field.id + '}' };
						} ) ),
						settings.reply_field,
						function ( value ) {
							changeSetting( 'reply_field', value );
							renderPanel();
						}
					)
				) );
				if ( ! settings.reply_field ) {
					replyControls.push( notice( __( 'Choose which email field the confirmation is sent to.', 'leadloop' ), 'warning' ) );
				}
			} else {
				replyControls.push( notice( __( 'This form has no Email field yet. Add one so the confirmation has an address to go to.', 'leadloop' ), 'warning' ) );
			}

			replyControls.push(
				labelled( __( 'Subject', 'leadloop' ), mergeTagTarget( textInput( settings.reply_subject, function ( value ) {
					changeSetting( 'reply_subject', value );
				} ) ) ),
				labelled( __( 'Message', 'leadloop' ), mergeTagTarget( textArea( settings.reply_message, function ( value ) {
					changeSetting( 'reply_message', value );
				}, { rows: 7 } ) ) )
			);
		}

		panel.appendChild( panelSection( __( 'Notification to you', 'leadloop' ), notifyControls ) );
		panel.appendChild( panelSection( __( 'Confirmation to the visitor', 'leadloop' ), replyControls ) );

		if ( settings.notify_enabled || settings.reply_enabled ) {
			panel.appendChild( buildMergeTags() );
		}
	}

	/**
	 * Builds the collapsible list of merge tags for email subjects and messages.
	 *
	 * @return {HTMLElement} Details element.
	 */
	function buildMergeTags() {
		var tags = [
			{ tag: '{form_title}', label: __( 'Form name', 'leadloop' ) },
			{ tag: '{site_name}', label: __( 'Site name', 'leadloop' ) },
			{ tag: '{all_fields}', label: __( 'All answers (message only)', 'leadloop' ) },
		].concat( state.form.fields.map( function ( field ) {
			return { tag: '{' + field.id + '}', label: fieldTitle( field ) };
		} ) );

		return el( 'details', { class: 'llb-merge-tags' }, [
			el( 'summary', { text: __( 'Available merge tags', 'leadloop' ) } ),
			el( 'p', { class: 'llb-control-help', text: __( 'Click inside a subject or message, then click a tag to insert it. Each tag is replaced with the real value when the email is sent.', 'leadloop' ) } ),
			el( 'div', { class: 'llb-chips' }, tags.map( function ( item ) {
				return el(
					'button',
					{
						type: 'button',
						class: 'llb-chip llb-chip--field',
						on: {
							click: function () {
								if ( state.mergeTarget && root.contains( state.mergeTarget ) ) {
									insertAtCursor( state.mergeTarget, item.tag );
								} else {
									copyText( item.tag, __( 'Tag copied. Paste it into a subject or message.', 'leadloop' ) );
								}
							},
						},
					},
					[ el( 'span', { text: item.label } ), el( 'code', { text: item.tag } ) ]
				);
			} ) ),
		] );
	}

	/* ---------------------------------------------------------------------
	 * Style tab
	 * ------------------------------------------------------------------- */

	/**
	 * Builds a colour picker paired with a hex text input.
	 *
	 * @param {string} labelText Label.
	 * @param {string} key       Style setting name.
	 * @return {HTMLElement} Control.
	 */
	function colorControl( labelText, key ) {
		var style = state.form.settings.style;
		var picker = el( 'input', { type: 'color', class: 'llb-color-picker', value: style[ key ], tabIndex: -1, 'aria-hidden': 'true' } );
		var hexInput = textInput( style[ key ], function ( value ) {
			if ( /^#[0-9a-f]{6}$/i.test( value ) ) {
				picker.value = value;
				changeStyle( key, value.toLowerCase() );
			}
		}, { class: 'llb-input llb-color-hex', maxLength: 7, spellcheck: false } );

		picker.addEventListener( 'input', function () {
			hexInput.value = picker.value;
			changeStyle( key, picker.value );
		} );
		hexInput.addEventListener( 'blur', function () {
			hexInput.value = style[ key ];
		} );

		return labelled( labelText, el( 'div', { class: 'llb-color' }, [ picker, hexInput ] ) );
	}

	/**
	 * Builds a pixel size input.
	 *
	 * @param {string} labelText Label.
	 * @param {string} key       Style setting name.
	 * @param {number} minimum   Smallest allowed value.
	 * @param {number} maximum   Largest allowed value.
	 * @return {HTMLElement} Control.
	 */
	function pixelControl( labelText, key, minimum, maximum ) {
		var input = textInput( state.form.settings.style[ key ], function ( value ) {
			var size = Math.min( maximum, Math.max( minimum, parseInt( value, 10 ) || 0 ) );

			changeStyle( key, size );
		}, { type: 'number', min: minimum, max: maximum, step: 1 } );

		// Show the value that was kept when the typed one was outside the limits.
		input.addEventListener( 'blur', function () {
			input.value = state.form.settings.style[ key ];
		} );

		return labelled( labelText, el( 'div', { class: 'llb-suffix-input' }, [ input, el( 'span', { class: 'llb-suffix', text: 'px', 'aria-hidden': 'true' } ) ] ) );
	}

	function renderStyleTab( panel ) {
		panel.appendChild( panelSection( __( 'Colours', 'leadloop' ), [
			el( 'div', { class: 'llb-control-row' }, [
				colorControl( __( 'Button and accent', 'leadloop' ), 'accent' ),
				colorControl( __( 'Button text', 'leadloop' ), 'button_text' ),
			] ),
			el( 'div', { class: 'llb-control-row' }, [
				colorControl( __( 'Labels', 'leadloop' ), 'label_color' ),
				colorControl( __( 'Field text', 'leadloop' ), 'text_color' ),
			] ),
			el( 'div', { class: 'llb-control-row' }, [
				colorControl( __( 'Field background', 'leadloop' ), 'input_bg' ),
				colorControl( __( 'Field border', 'leadloop' ), 'border_color' ),
			] ),
		] ) );

		panel.appendChild( panelSection( __( 'Sizes', 'leadloop' ), [
			el( 'div', { class: 'llb-control-row' }, [
				pixelControl( __( 'Corner roundness', 'leadloop' ), 'radius', 0, 50 ),
				pixelControl( __( 'Text size', 'leadloop' ), 'font_size', 10, 40 ),
			] ),
			el( 'div', { class: 'llb-control-row' }, [
				pixelControl( __( 'Space between fields', 'leadloop' ), 'gap', 0, 80 ),
				pixelControl( __( 'Form width', 'leadloop' ), 'max_width', 240, 2000 ),
			] ),
			toggle( __( 'Full-width submit button', 'leadloop' ), state.form.settings.style.button_full, function ( checked ) {
				changeStyle( 'button_full', checked );
			} ),
		] ) );

		panel.appendChild( el( 'button', {
			type: 'button',
			class: 'llb-button llb-reset-style',
			text: __( 'Reset to defaults', 'leadloop' ),
			on: {
				click: function () {
					state.form.settings.style = cloneData( STYLE_DEFAULTS );
					markDirty();
					renderCanvas();
					renderPanel();
				},
			},
		} ) );
	}

	/* ---------------------------------------------------------------------
	 * Start-up
	 * ------------------------------------------------------------------- */

	/**
	 * Publishes the top bar height so the side columns can stick below it.
	 */
	function syncStickyOffset() {
		root.style.setProperty( '--llb-topbar-height', refs.topbar.offsetHeight + 'px' );
	}

	function bindGlobalEvents() {
		window.addEventListener( 'beforeunload', function ( event ) {
			if ( state.dirty ) {
				event.preventDefault();
				event.returnValue = '';
			}
		} );

		window.addEventListener( 'resize', syncStickyOffset );

		document.addEventListener( 'keydown', function ( event ) {
			if ( ( event.ctrlKey || event.metaKey ) && event.key.toLowerCase() === 's' ) {
				event.preventDefault();
				saveForm();
			} else if ( event.key === 'Escape' && ! refs.helpPopover.hidden ) {
				toggleHelp( false );
				refs.helpButton.focus();
			}
		} );

		document.addEventListener( 'click', function ( event ) {
			if ( ! refs.helpPopover.hidden && ! event.target.closest( '.llb-help' ) ) {
				toggleHelp( false );
			}
		} );
	}

	function init() {
		refs.topbar = buildTopbar();
		refs.toast = el( 'div', { class: 'llb-toast', role: 'status', 'aria-live': 'polite', hidden: true } );

		root.appendChild( refs.topbar );
		root.appendChild( el( 'div', { class: 'llb-layout' }, [ buildPalette(), buildCanvas(), buildPanel() ] ) );
		root.appendChild( refs.toast );

		renderShortcode();
		updateSaveUi();
		renderCanvas();
		renderPanel();
		initSorting();
		bindGlobalEvents();
		syncStickyOffset();
	}

	init();
} )();
