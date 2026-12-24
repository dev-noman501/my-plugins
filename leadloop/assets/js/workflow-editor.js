/**
 * LeadLoop workflow editor: one trigger followed by an ordered list of steps.
 */
( function () {
	'use strict';

	var config = window.leadloopWorkflow;
	var root = document.getElementById( 'leadloop-workflow' );

	if ( ! config || ! root ) {
		return;
	}

	var __ = wp.i18n.__;
	var _n = wp.i18n._n;
	var sprintf = wp.i18n.sprintf;

	var TOAST_DURATION = 3500;
	var MAX_WAIT_AMOUNT = 1000;
	var EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
	var URL_PATTERN = /^https?:\/\/\S+$/i;
	var TAG_TRIGGERS = [ 'tag_added', 'tag_removed' ];
	var TAG_RULES = [ 'has_tag', 'not_has_tag' ];
	var VALUELESS_RULES = [ 'field_empty', 'field_not_empty' ];

	// Element properties that can only be set as attributes.
	var READ_ONLY_PROPERTIES = [ 'list' ];

	var ICON_PATHS = {
		trigger: 'M13 2L4 14h7l-1 8 9-12h-7z',
		send_email: 'M3 6h18v12H3zM3 7l9 6 9-6',
		add_tag: 'M3 3h8l10 10-8 8L3 11zM8 11h6M11 8v6',
		remove_tag: 'M3 3h8l10 10-8 8L3 11zM8 11h6',
		webhook: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
		wait: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
		condition: 'M6 3v18M6 9a6 6 0 0 0 6 6h7M16 12l3 3-3 3',
		grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
		duplicate: 'M9 9h11v11H9zM5 15H4V4h11v1',
		trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
		back: 'M15 5l-7 7 7 7',
		plus: 'M12 5v14M5 12h14',
		up: 'M6 15l6-6 6 6',
		down: 'M6 9l6 6 6-6',
		alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
	};

	var STEP_DESCRIPTIONS = {
		send_email: __( 'Email the contact, yourself or anyone else.', 'leadloop' ),
		add_tag: __( 'Put one or more tags on the contact.', 'leadloop' ),
		remove_tag: __( 'Take one or more tags off the contact.', 'leadloop' ),
		webhook: __( 'Send the contact to another app or service.', 'leadloop' ),
		wait: __( 'Pause before the next step runs.', 'leadloop' ),
		condition: __( 'Stop here unless a rule is true.', 'leadloop' ),
	};

	var RULE_GROUPS = [
		{
			label: __( 'Tags', 'leadloop' ),
			rules: [
				{ value: 'has_tag', label: __( 'The contact has the tag', 'leadloop' ) },
				{ value: 'not_has_tag', label: __( 'The contact does not have the tag', 'leadloop' ) },
			],
		},
		{
			label: __( 'Form answers', 'leadloop' ),
			rules: [
				{ value: 'field_equals', label: __( 'An answer is exactly', 'leadloop' ) },
				{ value: 'field_not_equals', label: __( 'An answer is not', 'leadloop' ) },
				{ value: 'field_contains', label: __( 'An answer contains', 'leadloop' ) },
				{ value: 'field_greater', label: __( 'An answer is greater than', 'leadloop' ) },
				{ value: 'field_less', label: __( 'An answer is less than', 'leadloop' ) },
				{ value: 'field_empty', label: __( 'An answer is empty', 'leadloop' ) },
				{ value: 'field_not_empty', label: __( 'An answer is not empty', 'leadloop' ) },
			],
		},
	];

	var UNIT_LABELS = {
		minutes: __( 'minutes', 'leadloop' ),
		hours: __( 'hours', 'leadloop' ),
		days: __( 'days', 'leadloop' ),
	};

	var state = {
		workflow: normalizeWorkflow( JSON.parse( JSON.stringify( config.workflow ) ) ),
		openStepId: null,
		confirmDeleteId: null,
		menuIndex: null,
		dirty: false,
		revision: 0,
		saveStatus: 'idle',
		mergeTargetKey: null,
		pendingFocus: null,
	};

	// DOM nodes that are built once and updated afterwards.
	var refs = { steps: {} };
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
			} else if ( key in node && READ_ONLY_PROPERTIES.indexOf( key ) === -1 ) {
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
		svg.setAttribute( 'class', 'llw-icon' );
		svg.setAttribute( 'aria-hidden', 'true' );
		svg.setAttribute( 'focusable', 'false' );
		path.setAttribute( 'd', ICON_PATHS[ name ] );
		svg.appendChild( path );

		return svg;
	}

	/**
	 * Creates a button that shows only an icon.
	 *
	 * @param {string}   iconName Key of ICON_PATHS.
	 * @param {string}   label    Accessible label, also used as tooltip.
	 * @param {Function} onClick  Click handler.
	 * @param {Object}   [props]  Extra properties.
	 * @return {HTMLButtonElement} Button.
	 */
	function iconButton( iconName, label, onClick, props ) {
		return el(
			'button',
			Object.assign( { type: 'button', class: 'llw-icon-button', title: label, 'aria-label': label, on: { click: onClick } }, props || {} ),
			[ icon( iconName ) ]
		);
	}

	function nextControlId() {
		controlCounter += 1;
		return 'llw-control-' + controlCounter;
	}

	/**
	 * Wraps a control with its label and optional help text.
	 *
	 * @param {string}      labelText  Label.
	 * @param {HTMLElement} control    Input, select or textarea.
	 * @param {string}      [helpText] Help text shown under the control.
	 * @return {HTMLElement} Field.
	 */
	function labelled( labelText, control, helpText ) {
		var help = helpText ? el( 'p', { class: 'llw-help-text', id: nextControlId(), text: helpText } ) : null;

		control.id = control.id || nextControlId();

		if ( help ) {
			control.setAttribute( 'aria-describedby', help.id );
		}

		return el( 'div', { class: 'llw-field' }, [
			el( 'label', { class: 'llw-label', htmlFor: control.id, text: labelText } ),
			control,
			help,
		] );
	}

	/**
	 * Creates a text-like input bound to a change handler.
	 *
	 * @param {string}   value   Current value.
	 * @param {Function} onInput Receives the new value.
	 * @param {Object}   [props] Extra properties.
	 * @return {HTMLInputElement} Input.
	 */
	function textInput( value, onInput, props ) {
		var input = el( 'input', Object.assign( { type: 'text', class: 'llw-input', value: value }, props || {} ) );

		input.addEventListener( 'input', function () {
			onInput( input.value );
		} );

		return input;
	}

	/**
	 * Creates a select from a list of choices.
	 *
	 * @param {Array}    choices  Items with "value" and "label", or groups with "label" and "rules".
	 * @param {string}   value    Current value.
	 * @param {Function} onChange Receives the new value.
	 * @param {Object}   [props]  Extra properties.
	 * @return {HTMLSelectElement} Select.
	 */
	function selectInput( choices, value, onChange, props ) {
		var select = el( 'select', Object.assign( { class: 'llw-input llw-select' }, props || {} ) );

		function option( choice ) {
			return el( 'option', { value: String( choice.value ), text: choice.label } );
		}

		choices.forEach( function ( choice ) {
			select.appendChild( choice.rules ? el( 'optgroup', { label: choice.label }, choice.rules.map( option ) ) : option( choice ) );
		} );

		select.value = String( value );
		select.addEventListener( 'change', function () {
			onChange( select.value );
		} );

		return select;
	}

	function notice( message, level ) {
		return el( 'p', { class: 'llw-notice is-' + level }, [ icon( 'alert' ), el( 'span', { text: message } ) ] );
	}

	/**
	 * Creates the datalist that suggests existing tag names.
	 *
	 * @return {HTMLElement} Datalist.
	 */
	function buildTagDatalist() {
		return el( 'datalist', { id: 'llw-tag-names' }, config.tags.map( function ( name ) {
			return el( 'option', { value: name } );
		} ) );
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
	 * Shows a short status message at the bottom of the screen.
	 *
	 * @param {string} message Message text.
	 * @param {string} variant "success" or "error".
	 */
	function showToast( message, variant ) {
		window.clearTimeout( toastTimer );
		refs.toast.textContent = message;
		refs.toast.className = 'llw-toast is-' + variant;
		refs.toast.hidden = false;
		toastTimer = window.setTimeout( function () {
			refs.toast.hidden = true;
		}, TOAST_DURATION );
	}

	/**
	 * Finds the control that carries a focus key.
	 *
	 * @param {string} key Focus key.
	 * @return {HTMLElement|null} Control.
	 */
	function findByFocusKey( key ) {
		return Array.prototype.filter.call( root.querySelectorAll( '[data-focus-key]' ), function ( node ) {
			return node.dataset.focusKey === key;
		} )[ 0 ] || null;
	}

	/* ---------------------------------------------------------------------
	 * Workflow state
	 * ------------------------------------------------------------------- */

	function normalizeWorkflow( workflow ) {
		workflow.steps = Array.isArray( workflow.steps ) ? workflow.steps : [];

		return workflow;
	}

	function getStep( stepId ) {
		return state.workflow.steps.filter( function ( step ) {
			return step.id === stepId;
		} )[ 0 ] || null;
	}

	function stepIndex( stepId ) {
		return state.workflow.steps.map( function ( step ) {
			return step.id;
		} ).indexOf( stepId );
	}

	function newStepId() {
		var stepId;

		do {
			stepId = 's_' + Math.random().toString( 36 ).slice( 2, 10 );
		} while ( getStep( stepId ) );

		return stepId;
	}

	/**
	 * Builds a new step with the defaults of its type.
	 *
	 * @param {string} type Step type.
	 * @return {Object} Step.
	 */
	function createStep( type ) {
		var defaults = {
			send_email: { to: 'contact', to_address: '', subject: '', message: '' },
			add_tag: { tags: '' },
			remove_tag: { tags: '' },
			webhook: { url: '' },
			wait: { amount: 1, unit: 'days' },
			condition: { rule: 'has_tag', tag: '', field_id: '', value: '' },
		};

		return Object.assign( { id: newStepId(), type: type }, defaults[ type ] );
	}

	/**
	 * Returns the form chosen in the trigger when the trigger is one specific form.
	 *
	 * @return {Object|null} Form, or null for any other trigger.
	 */
	function triggerForm() {
		var trigger = state.workflow.trigger;

		if ( trigger.type !== 'form_submitted' || ! trigger.form_id ) {
			return null;
		}

		return config.forms.filter( function ( form ) {
			return Number( form.id ) === Number( trigger.form_id );
		} )[ 0 ] || null;
	}

	function triggerFormIsMissing() {
		var trigger = state.workflow.trigger;

		return trigger.type === 'form_submitted' && !! trigger.form_id && ! triggerForm();
	}

	function fieldTitle( field ) {
		return field.label || field.id;
	}

	function isTagRule( rule ) {
		return TAG_RULES.indexOf( rule ) !== -1;
	}

	function markDirty() {
		state.dirty = true;
		state.revision += 1;

		if ( state.saveStatus !== 'saving' ) {
			state.saveStatus = 'idle';
		}

		updateSaveUi();
	}

	/**
	 * Changes a step setting that other parts of the card depend on.
	 *
	 * @param {Object} step  Step.
	 * @param {string} key   Setting name.
	 * @param {*}      value New value.
	 */
	function changeStepLayout( step, key, value ) {
		step[ key ] = value;
		markDirty();
		renderFlow();
	}

	/**
	 * Changes a step setting that only affects the summary and warnings.
	 *
	 * @param {Object} step  Step.
	 * @param {string} key   Setting name.
	 * @param {*}      value New value.
	 */
	function changeStepValue( step, key, value ) {
		step[ key ] = value;
		markDirty();
		refreshMeta();
	}

	function addStep( type, index ) {
		var step = createStep( type );

		state.workflow.steps.splice( index, 0, step );
		state.openStepId = step.id;
		state.menuIndex = null;
		state.confirmDeleteId = null;
		state.pendingFocus = 'toggle:' + step.id;
		markDirty();
		renderFlow();
	}

	function duplicateStep( stepId ) {
		var index = stepIndex( stepId );
		var copy = Object.assign( {}, state.workflow.steps[ index ], { id: newStepId() } );

		state.workflow.steps.splice( index + 1, 0, copy );
		state.openStepId = copy.id;
		state.pendingFocus = 'toggle:' + copy.id;
		markDirty();
		renderFlow();
	}

	function deleteStep( stepId ) {
		var index = stepIndex( stepId );
		var steps = state.workflow.steps;

		steps.splice( index, 1 );
		state.confirmDeleteId = null;

		if ( state.openStepId === stepId ) {
			state.openStepId = null;
		}

		state.pendingFocus = steps.length ? 'toggle:' + steps[ Math.min( index, steps.length - 1 ) ].id : 'add-step';
		markDirty();
		renderFlow();
	}

	function moveStep( fromIndex, toIndex, focusKey ) {
		var steps = state.workflow.steps;

		if ( toIndex < 0 || toIndex >= steps.length || fromIndex === toIndex ) {
			renderFlow();
			return;
		}

		steps.splice( toIndex, 0, steps.splice( fromIndex, 1 )[ 0 ] );
		state.pendingFocus = focusKey || null;
		markDirty();
		renderFlow();
	}

	function toggleStep( stepId ) {
		state.openStepId = state.openStepId === stepId ? null : stepId;
		state.confirmDeleteId = null;
		state.pendingFocus = 'toggle:' + stepId;
		renderFlow();
	}

	function openMenu( index, openerKey ) {
		state.menuIndex = state.menuIndex === index ? null : index;
		state.pendingFocus = state.menuIndex === null ? openerKey : 'menu-item:0';
		renderFlow();
	}

	function closeMenu( restoreFocus ) {
		var index = state.menuIndex;

		if ( index === null ) {
			return;
		}

		state.menuIndex = null;

		if ( restoreFocus ) {
			state.pendingFocus = index >= state.workflow.steps.length ? 'add-step' : 'insert:' + index;
		}

		renderFlow();
	}

	/* ---------------------------------------------------------------------
	 * Summaries and warnings
	 * ------------------------------------------------------------------- */

	/**
	 * Describes a wait in words, e.g. "Wait 2 days".
	 *
	 * @param {Object} step Wait step.
	 * @return {string} Summary.
	 */
	function waitSummary( step ) {
		var amount = Number( step.amount ) || 1;

		if ( step.unit === 'hours' ) {
			/* translators: %d: number of hours. */
			return sprintf( _n( 'Wait %d hour', 'Wait %d hours', amount, 'leadloop' ), amount );
		}

		if ( step.unit === 'days' ) {
			/* translators: %d: number of days. */
			return sprintf( _n( 'Wait %d day', 'Wait %d days', amount, 'leadloop' ), amount );
		}

		/* translators: %d: number of minutes. */
		return sprintf( _n( 'Wait %d minute', 'Wait %d minutes', amount, 'leadloop' ), amount );
	}

	/**
	 * Describes a condition in words.
	 *
	 * @param {Object} step Condition step.
	 * @return {string} Summary.
	 */
	function conditionSummary( step ) {
		var form = triggerForm();
		var field = form ? form.fields.filter( function ( candidate ) {
			return candidate.id === step.field_id;
		} )[ 0 ] : null;
		var fieldName = field ? fieldTitle( field ) : step.field_id;
		var formats = {
			/* translators: %s: tag name. */
			has_tag: __( 'Only if the contact has the tag “%s”', 'leadloop' ),
			/* translators: %s: tag name. */
			not_has_tag: __( 'Only if the contact does not have the tag “%s”', 'leadloop' ),
			/* translators: 1: form field name, 2: value. */
			field_equals: __( 'Only if “%1$s” is exactly “%2$s”', 'leadloop' ),
			/* translators: 1: form field name, 2: value. */
			field_not_equals: __( 'Only if “%1$s” is not “%2$s”', 'leadloop' ),
			/* translators: 1: form field name, 2: value. */
			field_contains: __( 'Only if “%1$s” contains “%2$s”', 'leadloop' ),
			/* translators: 1: form field name, 2: value. */
			field_greater: __( 'Only if “%1$s” is greater than “%2$s”', 'leadloop' ),
			/* translators: 1: form field name, 2: value. */
			field_less: __( 'Only if “%1$s” is less than “%2$s”', 'leadloop' ),
			/* translators: %s: form field name. */
			field_empty: __( 'Only if “%s” is empty', 'leadloop' ),
			/* translators: %s: form field name. */
			field_not_empty: __( 'Only if “%s” is not empty', 'leadloop' ),
		};

		if ( isTagRule( step.rule ) ) {
			return step.tag ? sprintf( formats[ step.rule ], step.tag ) : __( 'No tag chosen yet', 'leadloop' );
		}

		if ( ! step.field_id ) {
			return __( 'No form answer chosen yet', 'leadloop' );
		}

		return sprintf( formats[ step.rule ], fieldName, step.value );
	}

	/**
	 * Describes a step in one line.
	 *
	 * @param {Object} step Step.
	 * @return {string} Summary.
	 */
	function stepSummary( step ) {
		var recipient;

		switch ( step.type ) {
			case 'send_email':
				recipient = step.to === 'custom' ? ( step.to_address || config.adminEmail ) : __( 'the contact', 'leadloop' );

				return step.subject
					/* translators: 1: recipient, 2: email subject. */
					? sprintf( __( 'To %1$s: “%2$s”', 'leadloop' ), recipient, step.subject )
					/* translators: %s: recipient. */
					: sprintf( __( 'To %s', 'leadloop' ), recipient );

			case 'add_tag':
			case 'remove_tag':
				return step.tags || __( 'No tags chosen yet', 'leadloop' );

			case 'webhook':
				return step.url || __( 'No address yet', 'leadloop' );

			case 'wait':
				return waitSummary( step );

			default:
				return conditionSummary( step );
		}
	}

	/**
	 * Lists what should be checked in a step before it can do its job.
	 *
	 * @param {Object} step Step.
	 * @return {string[]} Warnings.
	 */
	function stepWarnings( step ) {
		var warnings = [];
		var form = triggerForm();

		if ( step.type === 'send_email' ) {
			if ( ! step.subject.trim() ) {
				warnings.push( __( 'This email has no subject.', 'leadloop' ) );
			}
			if ( ! step.message.trim() ) {
				warnings.push( __( 'This email has no message.', 'leadloop' ) );
			}
			if ( step.to === 'custom' && step.to_address.trim() && ! EMAIL_PATTERN.test( step.to_address.trim() ) ) {
				/* translators: %s: email address of the site administrator. */
				warnings.push( sprintf( __( 'The address is not a valid email address. Saved like this, the email goes to %s.', 'leadloop' ), config.adminEmail ) );
			}
		} else if ( step.type === 'add_tag' || step.type === 'remove_tag' ) {
			if ( ! step.tags.replace( /,/g, '' ).trim() ) {
				warnings.push( __( 'Add at least one tag.', 'leadloop' ) );
			}
		} else if ( step.type === 'webhook' ) {
			if ( ! step.url.trim() ) {
				warnings.push( __( 'Add the web address that should receive the data.', 'leadloop' ) );
			} else if ( ! URL_PATTERN.test( step.url.trim() ) ) {
				warnings.push( __( 'The address must start with https:// or http://.', 'leadloop' ) );
			}
		} else if ( step.type === 'condition' ) {
			if ( isTagRule( step.rule ) ) {
				if ( ! step.tag.trim() ) {
					warnings.push( __( 'Choose the tag to check.', 'leadloop' ) );
				}
			} else if ( ! form ) {
				warnings.push( __( 'Form answers can only be checked when the trigger is one specific form. Choose a form in the trigger above.', 'leadloop' ) );
			} else if ( ! step.field_id ) {
				warnings.push( __( 'Choose the form answer to check.', 'leadloop' ) );
			} else if ( ! form.fields.some( function ( field ) {
				return field.id === step.field_id;
			} ) ) {
				warnings.push( __( 'The chosen answer is not a field of this form. Choose another one.', 'leadloop' ) );
			}
		}

		return warnings;
	}

	/**
	 * Lists the warnings that concern the workflow as a whole.
	 *
	 * @return {string[]} Warnings.
	 */
	function workflowWarnings() {
		var warnings = [];

		if ( triggerFormIsMissing() ) {
			warnings.push( __( 'The form chosen in the trigger no longer exists. Choose another form.', 'leadloop' ) );
		}
		if ( ! state.workflow.steps.length ) {
			warnings.push( __( 'This workflow has no steps yet, so nothing happens when it starts.', 'leadloop' ) );
		}
		return warnings;
	}

	/**
	 * Fills a list element with warning lines.
	 *
	 * @param {HTMLElement} list     List element.
	 * @param {string[]}    warnings Warnings.
	 */
	function fillWarnings( list, warnings ) {
		list.textContent = '';
		list.hidden = ! warnings.length;
		warnings.forEach( function ( warning ) {
			list.appendChild( el( 'li', {}, [ icon( 'alert' ), el( 'span', { text: warning } ) ] ) );
		} );
	}

	/**
	 * Updates every summary, warning list and the warning counter in place.
	 */
	function refreshMeta() {
		var stepWarningCount = 0;
		var firstWarningStepId = null;
		var overall;
		var total;

		state.workflow.steps.forEach( function ( step ) {
			var nodes = refs.steps[ step.id ];
			var warnings = stepWarnings( step );

			stepWarningCount += warnings.length;

			if ( warnings.length && ! firstWarningStepId ) {
				firstWarningStepId = step.id;
			}
			if ( nodes ) {
				nodes.summary.textContent = stepSummary( step );
				nodes.card.classList.toggle( 'has-warning', warnings.length > 0 );
				fillWarnings( nodes.warnings, warnings );
			}
		} );

		overall = workflowWarnings();
		total = stepWarningCount + overall.length;

		fillWarnings(
			refs.flowWarnings,
			state.workflow.enabled && total ? overall.concat( __( 'This workflow is switched on but still has things to check.', 'leadloop' ) ) : overall
		);

		refs.warningCount.hidden = ! total;
		refs.warningCount.dataset.stepId = firstWarningStepId || '';
		/* translators: %d: number of warnings. */
		refs.warningCountLabel.textContent = sprintf( _n( '%d thing to check', '%d things to check', total, 'leadloop' ), total );
	}

	/* ---------------------------------------------------------------------
	 * Top bar
	 * ------------------------------------------------------------------- */

	function buildTopbar() {
		refs.titleInput = el( 'input', {
			type: 'text',
			class: 'llw-title',
			value: state.workflow.title,
			placeholder: __( 'Workflow name', 'leadloop' ),
			'aria-label': __( 'Workflow name', 'leadloop' ),
			on: {
				input: function () {
					state.workflow.title = refs.titleInput.value;
					markDirty();
				},
			},
		} );

		refs.switchLabel = el( 'span', { class: 'llw-switch-label' } );
		refs.switch = el( 'button', {
			type: 'button',
			class: 'llw-switch',
			role: 'switch',
			on: {
				click: function () {
					state.workflow.enabled = ! state.workflow.enabled;
					markDirty();
					updateSwitch();
					refreshMeta();
				},
			},
		}, [ el( 'span', { class: 'llw-switch-track', 'aria-hidden': 'true' }, [ el( 'span', { class: 'llw-switch-thumb' } ) ] ), refs.switchLabel ] );

		refs.warningCountLabel = el( 'span' );
		refs.warningCount = el( 'button', {
			type: 'button',
			class: 'llw-warning-count',
			hidden: true,
			title: __( 'Show the first thing to check', 'leadloop' ),
			on: { click: showFirstWarning },
		}, [ icon( 'alert' ), refs.warningCountLabel ] );

		refs.saveStatus = el( 'span', { class: 'llw-save-status', role: 'status', 'aria-live': 'polite' } );
		refs.saveButton = el( 'button', { type: 'button', class: 'llw-button llw-button--primary llw-save', on: { click: saveWorkflow } } );

		return el( 'header', { class: 'llw-topbar' }, [
			el( 'a', { class: 'llw-back', href: config.listUrl, title: __( 'Back to all workflows', 'leadloop' ), 'aria-label': __( 'Back to all workflows', 'leadloop' ) }, [ icon( 'back' ) ] ),
			el( 'div', { class: 'llw-topbar-main' }, [
				refs.titleInput,
				el( 'div', { class: 'llw-caption' }, [
					el( 'span', { text: __( 'Choose what starts it, then add the steps that follow. Steps run from top to bottom.', 'leadloop' ) } ),
					buildHelp(),
				] ),
			] ),
			el( 'div', { class: 'llw-topbar-actions' }, [ refs.switch, refs.warningCount, refs.saveStatus, refs.saveButton ] ),
		] );
	}

	function buildHelp() {
		var steps = [
			__( 'In the first card, choose what starts the workflow: a form submission, a tag or a new contact.', 'leadloop' ),
			__( 'Add steps below it: emails, tags, waits and conditions. They run from top to bottom for each contact.', 'leadloop' ),
			__( 'Click a step to change its settings. Drag it, or use the arrows, to change the order.', 'leadloop' ),
			__( 'Switch the workflow on and press “Save workflow”. It only runs while it is on.', 'leadloop' ),
		];

		refs.helpPopover = el( 'div', { class: 'llw-help-popover', id: 'llw-help-popover', role: 'dialog', 'aria-label': __( 'How workflows work', 'leadloop' ), hidden: true }, [
			el( 'strong', { class: 'llw-help-title', text: __( 'How it works', 'leadloop' ) } ),
			el( 'ol', { class: 'llw-help-steps' }, steps.map( function ( step ) {
				return el( 'li', { text: step } );
			} ) ),
		] );

		refs.helpButton = el( 'button', {
			type: 'button',
			class: 'llw-help-button',
			text: '?',
			'aria-label': __( 'How does this work?', 'leadloop' ),
			'aria-expanded': 'false',
			'aria-controls': 'llw-help-popover',
			on: {
				click: function () {
					toggleHelp( refs.helpPopover.hidden );
				},
			},
		} );

		return el( 'span', { class: 'llw-help' }, [ refs.helpButton, refs.helpPopover ] );
	}

	function toggleHelp( open ) {
		refs.helpPopover.hidden = ! open;
		refs.helpButton.setAttribute( 'aria-expanded', open ? 'true' : 'false' );
	}

	function updateSwitch() {
		var isOn = !! state.workflow.enabled;

		refs.switch.classList.toggle( 'is-on', isOn );
		refs.switch.setAttribute( 'aria-checked', isOn ? 'true' : 'false' );
		refs.switchLabel.textContent = isOn ? __( 'Workflow is on', 'leadloop' ) : __( 'Workflow is off', 'leadloop' );
	}

	/**
	 * Opens the first step that has a warning, or scrolls to the workflow warnings.
	 */
	function showFirstWarning() {
		var stepId = refs.warningCount.dataset.stepId;

		if ( ! stepId ) {
			refs.flowWarnings.scrollIntoView( { block: 'center' } );
			return;
		}

		state.openStepId = stepId;
		state.pendingFocus = 'toggle:' + stepId;
		renderFlow();
		refs.steps[ stepId ].card.scrollIntoView( { block: 'center' } );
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
		refs.saveStatus.className = 'llw-save-status is-' + modifier;
		refs.saveButton.textContent = isSaving ? __( 'Saving…', 'leadloop' ) : __( 'Save workflow', 'leadloop' );
		refs.saveButton.disabled = isSaving;
	}

	/**
	 * Saves the workflow through the REST API.
	 */
	function saveWorkflow() {
		var revisionAtSave = state.revision;
		var wasNew = ! state.workflow.id;
		var failMessage = __( 'The workflow could not be saved. Please try again.', 'leadloop' );

		if ( state.saveStatus === 'saving' ) {
			return;
		}

		state.saveStatus = 'saving';
		updateSaveUi();

		fetch( config.restUrl + 'workflows/' + state.workflow.id, {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': config.nonce },
			body: JSON.stringify( {
				title: state.workflow.title,
				enabled: state.workflow.enabled,
				trigger: state.workflow.trigger,
				steps: state.workflow.steps,
			} ),
		} )
			.then( function ( response ) {
				return response.json().then( function ( body ) {
					if ( ! response.ok || ! body.workflow ) {
						throw new Error( body.message || failMessage );
					}
					return body;
				} );
			} )
			.then( function ( body ) {
				applySavedWorkflow( body, revisionAtSave );
				if ( wasNew ) {
					window.history.replaceState( null, '', config.editorUrl + '&workflow=' + body.id );
				}
				showToast( __( 'Workflow saved.', 'leadloop' ), 'success' );
			} )
			.catch( function ( error ) {
				state.saveStatus = 'error';
				updateSaveUi();
				showToast( error.message || failMessage, 'error' );
			} );
	}

	/**
	 * Applies the server response of a save.
	 *
	 * Edits made while the request was running are kept and stay unsaved.
	 *
	 * @param {Object} body           Response body: id and sanitized workflow.
	 * @param {number} revisionAtSave State revision when the save started.
	 */
	function applySavedWorkflow( body, revisionAtSave ) {
		var openIndex = stepIndex( state.openStepId );

		if ( state.revision === revisionAtSave ) {
			state.workflow = normalizeWorkflow( body.workflow );
			state.openStepId = openIndex > -1 && state.workflow.steps[ openIndex ] ? state.workflow.steps[ openIndex ].id : null;
			state.dirty = false;
			state.saveStatus = 'saved';

			if ( refs.titleInput.value !== state.workflow.title ) {
				refs.titleInput.value = state.workflow.title;
			}
			updateSwitch();
			renderFlow();
		} else {
			state.workflow.id = body.id;
			state.saveStatus = 'idle';
		}

		updateSaveUi();
	}

	/* ---------------------------------------------------------------------
	 * Trigger card
	 * ------------------------------------------------------------------- */

	function buildTrigger() {
		var trigger = state.workflow.trigger;
		var body = [];
		var formChoices;

		body.push( labelled( __( 'Start the workflow when', 'leadloop' ), selectInput(
			Object.keys( config.triggerTypes ).map( function ( type ) {
				return { value: type, label: config.triggerTypes[ type ] };
			} ),
			trigger.type,
			function ( value ) {
				trigger.type = value;
				trigger.form_id = 0;
				trigger.tag = '';
				markDirty();
				renderFlow();
			},
			{ class: 'llw-input llw-select llw-trigger-type', 'data-focus-key': 'trigger-type' }
		) ) );

		if ( trigger.type === 'form_submitted' ) {
			formChoices = [ { value: 0, label: __( 'Any form', 'leadloop' ) } ].concat( config.forms.map( function ( form ) {
				return { value: form.id, label: form.title };
			} ) );

			if ( triggerFormIsMissing() ) {
				formChoices.push( { value: trigger.form_id, label: __( '(deleted form)', 'leadloop' ) } );
			}

			body.push( labelled( __( 'Which form', 'leadloop' ), selectInput(
				formChoices,
				trigger.form_id,
				function ( value ) {
					trigger.form_id = Number( value );
					markDirty();
					renderFlow();
				},
				{ class: 'llw-input llw-select llw-trigger-form', 'data-focus-key': 'trigger-form' }
			) ) );

			if ( triggerFormIsMissing() ) {
				body.push( notice( __( 'This form no longer exists, so the workflow will not start. Choose another form.', 'leadloop' ), 'warning' ) );
			}

			body.push( el( 'p', { class: 'llw-help-text', text: __( 'The workflow starts only when the submission is saved as a contact, which needs an email address or a phone number.', 'leadloop' ) } ) );
		} else if ( TAG_TRIGGERS.indexOf( trigger.type ) !== -1 ) {
			body.push( labelled(
				__( 'Which tag', 'leadloop' ),
				textInput( trigger.tag, function ( value ) {
					trigger.tag = value;
					markDirty();
				}, { class: 'llw-input llw-trigger-tag', list: 'llw-tag-names', placeholder: __( 'Any tag', 'leadloop' ), 'data-focus-key': 'trigger-tag' } ),
				__( 'Leave empty for any tag.', 'leadloop' )
			) );
		} else {
			body.push( el( 'p', { class: 'llw-help-text', text: __( 'The workflow starts once for every new contact.', 'leadloop' ) } ) );
		}

		return el( 'section', { class: 'llw-card llw-trigger', 'aria-label': __( 'Trigger', 'leadloop' ) }, [
			el( 'div', { class: 'llw-trigger-head' }, [
				el( 'span', { class: 'llw-badge llw-badge--trigger' }, [ icon( 'trigger' ) ] ),
				el( 'div', {}, [
					el( 'span', { class: 'llw-eyebrow', text: __( 'Trigger', 'leadloop' ) } ),
					el( 'h2', { class: 'llw-card-title', text: __( 'When this happens', 'leadloop' ) } ),
				] ),
			] ),
			el( 'div', { class: 'llw-trigger-body' }, body ),
		] );
	}

	/* ---------------------------------------------------------------------
	 * Step cards
	 * ------------------------------------------------------------------- */

	/**
	 * Builds the menu that adds a step of the chosen type.
	 *
	 * @param {number} index Position the new step is inserted at.
	 * @return {HTMLElement} Menu.
	 */
	function buildMenu( index ) {
		var types = Object.keys( config.stepTypes );

		return el( 'div', {
			class: 'llw-menu',
			role: 'menu',
			'aria-label': __( 'Choose a step to add', 'leadloop' ),
			on: {
				keydown: function ( event ) {
					var items = Array.prototype.slice.call( event.currentTarget.querySelectorAll( '.llw-menu-item' ) );
					var current = items.indexOf( document.activeElement );
					var targets = { ArrowDown: current + 1, ArrowUp: current - 1, Home: 0, End: items.length - 1 };

					if ( event.key in targets ) {
						event.preventDefault();
						items[ ( targets[ event.key ] + items.length ) % items.length ].focus();
					}
				},
			},
		}, types.map( function ( type, position ) {
			return el( 'button', {
				type: 'button',
				class: 'llw-menu-item llw-menu-item--' + type,
				role: 'menuitem',
				'data-type': type,
				'data-focus-key': 'menu-item:' + position,
				on: {
					click: function () {
						addStep( type, index );
					},
				},
			}, [
				el( 'span', { class: 'llw-badge llw-badge--' + type }, [ icon( type ) ] ),
				el( 'span', { class: 'llw-menu-text' }, [
					el( 'strong', { text: config.stepTypes[ type ] } ),
					el( 'span', { text: STEP_DESCRIPTIONS[ type ] } ),
				] ),
			] );
		} ) );
	}

	/**
	 * Builds the line between two cards with its "add a step here" button.
	 *
	 * @param {number} index Position a new step is inserted at.
	 * @return {HTMLElement} Connector.
	 */
	function buildConnector( index ) {
		var isOpen = state.menuIndex === index;

		return el( 'div', { class: 'llw-connector' + ( isOpen ? ' is-open' : '' ) }, [
			iconButton( 'plus', __( 'Add a step here', 'leadloop' ), function () {
				openMenu( index, 'insert:' + index );
			}, { class: 'llw-insert', 'aria-haspopup': 'menu', 'aria-expanded': isOpen ? 'true' : 'false', 'data-focus-key': 'insert:' + index } ),
			isOpen ? buildMenu( index ) : null,
		] );
	}

	function buildDeleteConfirm( step ) {
		return el( 'div', { class: 'llw-confirm', role: 'alert' }, [
			el( 'span', { text: __( 'Delete this step?', 'leadloop' ) } ),
			el( 'div', { class: 'llw-confirm-actions' }, [
				el( 'button', {
					type: 'button',
					class: 'llw-button llw-button--small llw-confirm-cancel',
					text: __( 'Cancel', 'leadloop' ),
					'data-focus-key': 'confirm-cancel:' + step.id,
					on: {
						click: function () {
							state.confirmDeleteId = null;
							state.pendingFocus = 'delete:' + step.id;
							renderFlow();
						},
					},
				} ),
				el( 'button', {
					type: 'button',
					class: 'llw-button llw-button--small llw-button--danger llw-confirm-delete',
					text: __( 'Delete step', 'leadloop' ),
					on: {
						click: function () {
							deleteStep( step.id );
						},
					},
				} ),
			] ),
		] );
	}

	function buildStepActions( step, index ) {
		var lastIndex = state.workflow.steps.length - 1;

		return el( 'div', { class: 'llw-step-actions' }, [
			iconButton( 'up', __( 'Move up', 'leadloop' ), function () {
				moveStep( index, index - 1, 'up:' + step.id );
			}, { class: 'llw-icon-button llw-move-up', disabled: index === 0, 'data-focus-key': 'up:' + step.id } ),
			iconButton( 'down', __( 'Move down', 'leadloop' ), function () {
				moveStep( index, index + 1, 'down:' + step.id );
			}, { class: 'llw-icon-button llw-move-down', disabled: index === lastIndex, 'data-focus-key': 'down:' + step.id } ),
			iconButton( 'duplicate', __( 'Duplicate', 'leadloop' ), function () {
				duplicateStep( step.id );
			}, { class: 'llw-icon-button llw-duplicate' } ),
			iconButton( 'trash', __( 'Delete', 'leadloop' ), function () {
				state.confirmDeleteId = step.id;
				state.pendingFocus = 'confirm-cancel:' + step.id;
				renderFlow();
			}, { class: 'llw-icon-button llw-icon-button--danger llw-delete', 'data-focus-key': 'delete:' + step.id } ),
		] );
	}

	/**
	 * Builds one step: its connector, header, settings and warnings.
	 *
	 * @param {Object} step  Step.
	 * @param {number} index Position in the workflow.
	 * @return {HTMLElement} List item.
	 */
	function buildStep( step, index ) {
		var isOpen = state.openStepId === step.id;
		var bodyId = 'llw-step-body-' + step.id;
		var summary = el( 'span', { class: 'llw-step-summary' } );
		var warnings = el( 'ul', { class: 'llw-warnings', hidden: true } );
		var card = el( 'div', { class: 'llw-card llw-step llw-step--' + step.type + ( isOpen ? ' is-open' : '' ) }, [
			el( 'div', { class: 'llw-step-head' }, [
				el( 'span', { class: 'llw-handle', title: __( 'Drag to reorder', 'leadloop' ), 'aria-hidden': 'true' }, [ icon( 'grip' ) ] ),
				el( 'button', {
					type: 'button',
					class: 'llw-step-toggle',
					'aria-expanded': isOpen ? 'true' : 'false',
					'aria-controls': bodyId,
					'data-focus-key': 'toggle:' + step.id,
					on: {
						click: function () {
							toggleStep( step.id );
						},
					},
				}, [
					el( 'span', { class: 'llw-step-number', text: String( index + 1 ) } ),
					el( 'span', { class: 'llw-badge llw-badge--' + step.type }, [ icon( step.type ) ] ),
					el( 'span', { class: 'llw-step-text' }, [
						el( 'span', { class: 'llw-step-type', text: config.stepTypes[ step.type ] } ),
						summary,
					] ),
				] ),
				buildStepActions( step, index ),
			] ),
			state.confirmDeleteId === step.id ? buildDeleteConfirm( step ) : null,
			isOpen ? el( 'div', { class: 'llw-step-body', id: bodyId }, buildStepSettings( step ) ) : null,
			warnings,
		] );

		refs.steps[ step.id ] = { card: card, summary: summary, warnings: warnings };

		return el( 'li', { class: 'llw-step-item', 'data-step-id': step.id }, [ buildConnector( index ), card ] );
	}

	/**
	 * Returns the settings controls of a step.
	 *
	 * @param {Object} step Step.
	 * @return {HTMLElement[]} Controls.
	 */
	function buildStepSettings( step ) {
		switch ( step.type ) {
			case 'send_email':
				return buildEmailSettings( step );

			case 'add_tag':
			case 'remove_tag':
				return buildTagSettings( step );

			case 'webhook':
				return buildWebhookSettings( step );

			case 'wait':
				return buildWaitSettings( step );

			default:
				return buildConditionSettings( step );
		}
	}

	/**
	 * Marks an email text control as a target for merge tag chips.
	 *
	 * @param {HTMLElement} input Subject or message control.
	 * @return {HTMLElement} The same control.
	 */
	function mergeTagTarget( input ) {
		input.addEventListener( 'focus', function () {
			state.mergeTargetKey = input.dataset.focusKey;
		} );

		return input;
	}

	function buildEmailSettings( step ) {
		var isCustom = step.to === 'custom';
		var recipients = [
			{ value: 'contact', label: __( 'The contact', 'leadloop' ) },
			{ value: 'custom', label: __( 'Another address', 'leadloop' ) },
		];
		var message = el( 'textarea', {
			class: 'llw-input llw-textarea llw-email-message',
			rows: 6,
			value: step.message,
			'data-focus-key': 'message:' + step.id,
			on: {
				input: function () {
					changeStepValue( step, 'message', message.value );
				},
			},
		} );

		return [
			el( 'div', { class: 'llw-field' }, [
				el( 'span', { class: 'llw-label', id: 'llw-send-to-' + step.id, text: __( 'Send to', 'leadloop' ) } ),
				el( 'div', { class: 'llw-segmented', role: 'group', 'aria-labelledby': 'llw-send-to-' + step.id }, recipients.map( function ( recipient ) {
					return el( 'button', {
						type: 'button',
						class: 'llw-segment' + ( step.to === recipient.value ? ' is-active' : '' ),
						text: recipient.label,
						'aria-pressed': step.to === recipient.value ? 'true' : 'false',
						'data-value': recipient.value,
						'data-focus-key': 'to-' + recipient.value + ':' + step.id,
						on: {
							click: function () {
								changeStepLayout( step, 'to', recipient.value );
							},
						},
					} );
				} ) ),
				isCustom ? null : el( 'p', { class: 'llw-help-text', text: __( 'The email goes to the contact’s email address. Contacts without one are skipped.', 'leadloop' ) } ),
			] ),
			isCustom ? labelled(
				__( 'Email address', 'leadloop' ),
				textInput( step.to_address, function ( value ) {
					changeStepValue( step, 'to_address', value );
				}, { type: 'email', class: 'llw-input llw-email-address', placeholder: config.adminEmail, 'data-focus-key': 'address:' + step.id } ),
				/* translators: %s: email address of the site administrator. */
				sprintf( __( 'Leave empty to send it to %s.', 'leadloop' ), config.adminEmail )
			) : null,
			labelled( __( 'Subject', 'leadloop' ), mergeTagTarget( textInput( step.subject, function ( value ) {
				changeStepValue( step, 'subject', value );
			}, { class: 'llw-input llw-email-subject', 'data-focus-key': 'subject:' + step.id } ) ) ),
			labelled( __( 'Message', 'leadloop' ), mergeTagTarget( message ) ),
			buildMergeTags( step ),
		];
	}

	/**
	 * Builds the collapsible list of merge tags for an email step.
	 *
	 * @param {Object} step Email step.
	 * @return {HTMLElement} Details element.
	 */
	function buildMergeTags( step ) {
		var form = triggerForm();
		var isFormTrigger = state.workflow.trigger.type === 'form_submitted';
		var items = [
			{ tag: '{name}', label: __( 'Contact name', 'leadloop' ) },
			{ tag: '{email}', label: __( 'Contact email', 'leadloop' ) },
			{ tag: '{phone}', label: __( 'Contact phone', 'leadloop' ) },
			{ tag: '{site_name}', label: __( 'Site name', 'leadloop' ) },
			{ tag: '{workflow_name}', label: __( 'Workflow name', 'leadloop' ) },
		];
		var note;

		if ( isFormTrigger ) {
			items.push(
				{ tag: '{form_title}', label: __( 'Form name', 'leadloop' ) },
				{ tag: '{all_fields}', label: __( 'All answers (message only)', 'leadloop' ) }
			);
		}

		if ( form ) {
			form.fields.forEach( function ( field ) {
				items.push( { tag: '{' + field.id + '}', label: fieldTitle( field ) } );
			} );
			note = __( 'Click a tag to insert it into the subject or message. It is replaced with the real value when the email is sent.', 'leadloop' );
		} else if ( isFormTrigger ) {
			note = __( 'Click a tag to insert it. To get a tag for each form answer, choose one specific form in the trigger above.', 'leadloop' );
		} else {
			note = __( 'Click a tag to insert it. Tags for form answers are available when the trigger is a form submission.', 'leadloop' );
		}

		return el( 'details', { class: 'llw-merge-tags' }, [
			el( 'summary', { text: __( 'Available merge tags', 'leadloop' ) } ),
			el( 'p', { class: 'llw-help-text', text: note } ),
			el( 'div', { class: 'llw-chips' }, items.map( function ( item ) {
				return el( 'button', {
					type: 'button',
					class: 'llw-chip',
					'data-tag': item.tag,
					/* translators: %s: what the merge tag stands for. */
					title: sprintf( __( 'Insert “%s”', 'leadloop' ), item.label ),
					on: {
						click: function () {
							var ownKeys = [ 'subject:' + step.id, 'message:' + step.id ];
							var key = ownKeys.indexOf( state.mergeTargetKey ) !== -1 ? state.mergeTargetKey : ownKeys[ 1 ];

							insertAtCursor( findByFocusKey( key ), item.tag );
						},
					},
				}, [ el( 'span', { text: item.label } ), el( 'code', { text: item.tag } ) ] );
			} ) ),
		] );
	}

	function buildTagSettings( step ) {
		return [
			labelled(
				step.type === 'add_tag' ? __( 'Tags to add', 'leadloop' ) : __( 'Tags to remove', 'leadloop' ),
				textInput( step.tags, function ( value ) {
					changeStepValue( step, 'tags', value );
				}, { class: 'llw-input llw-step-tags', list: 'llw-tag-names', placeholder: __( 'For example: new lead, newsletter', 'leadloop' ), 'data-focus-key': 'tags:' + step.id } ),
				__( 'Separate tags with commas.', 'leadloop' )
			),
		];
	}

	function buildWebhookSettings( step ) {
		return [
			labelled(
				__( 'Web address (URL)', 'leadloop' ),
				textInput( step.url, function ( value ) {
					changeStepValue( step, 'url', value );
				}, { class: 'llw-input llw-webhook-url', type: 'url', placeholder: 'https://', 'data-focus-key': 'url:' + step.id } ),
				__( 'The contact, its tags and the form answers are sent here as JSON (POST). Paste the webhook address your other app gives you.', 'leadloop' )
			),
		];
	}

	function buildWaitSettings( step ) {
		var amount = el( 'input', {
			type: 'number',
			class: 'llw-input llw-wait-amount',
			min: 1,
			max: MAX_WAIT_AMOUNT,
			step: 1,
			value: step.amount,
			'data-focus-key': 'amount:' + step.id,
			on: {
				input: function () {
					var number = Math.round( Number( amount.value ) );

					if ( number >= 1 ) {
						changeStepValue( step, 'amount', Math.min( MAX_WAIT_AMOUNT, number ) );
					}
				},
				blur: function () {
					amount.value = step.amount;
				},
			},
		} );
		var unit = selectInput(
			config.waitUnits.map( function ( unitName ) {
				return { value: unitName, label: UNIT_LABELS[ unitName ] || unitName };
			} ),
			step.unit,
			function ( value ) {
				changeStepValue( step, 'unit', value );
			},
			{ class: 'llw-input llw-select llw-wait-unit', 'aria-label': __( 'Time unit', 'leadloop' ), 'data-focus-key': 'unit:' + step.id }
		);

		amount.id = nextControlId();

		return [
			el( 'div', { class: 'llw-field' }, [
				el( 'label', { class: 'llw-label', htmlFor: amount.id, text: __( 'Wait for', 'leadloop' ) } ),
				el( 'div', { class: 'llw-inline' }, [ amount, unit ] ),
			] ),
			el( 'p', { class: 'llw-help-text', text: __( 'Waits are checked about once a minute by WordPress’s scheduled tasks, which run when someone visits the site. On a quiet site the next step can start later than planned.', 'leadloop' ) } ),
		];
	}

	function buildConditionSettings( step ) {
		var form = triggerForm();
		var controls = [
			labelled( __( 'Continue only if', 'leadloop' ), selectInput( RULE_GROUPS, step.rule, function ( value ) {
				changeStepLayout( step, 'rule', value );
			}, { class: 'llw-input llw-select llw-condition-rule', 'data-focus-key': 'rule:' + step.id } ) ),
		];
		var fieldChoices;

		if ( isTagRule( step.rule ) ) {
			controls.push( labelled( __( 'Tag', 'leadloop' ), textInput( step.tag, function ( value ) {
				changeStepValue( step, 'tag', value );
			}, { class: 'llw-input llw-condition-tag', list: 'llw-tag-names', 'data-focus-key': 'condition-tag:' + step.id } ) ) );
		} else {
			fieldChoices = [ { value: '', label: __( 'Choose an answer…', 'leadloop' ) } ].concat( ( form ? form.fields : [] ).map( function ( field ) {
				return { value: field.id, label: fieldTitle( field ) };
			} ) );

			if ( step.field_id && ! fieldChoices.some( function ( choice ) {
				return choice.value === step.field_id;
			} ) ) {
				/* translators: %s: field id. */
				fieldChoices.push( { value: step.field_id, label: sprintf( __( '%s (not in this form)', 'leadloop' ), step.field_id ) } );
			}

			controls.push( labelled( __( 'Form answer', 'leadloop' ), selectInput( fieldChoices, step.field_id, function ( value ) {
				changeStepValue( step, 'field_id', value );
			}, { class: 'llw-input llw-select llw-condition-field', disabled: ! form, 'data-focus-key': 'condition-field:' + step.id } ) ) );

			if ( VALUELESS_RULES.indexOf( step.rule ) === -1 ) {
				controls.push( labelled( __( 'Value', 'leadloop' ), textInput( step.value, function ( value ) {
					changeStepValue( step, 'value', value );
				}, { class: 'llw-input llw-condition-value', 'data-focus-key': 'condition-value:' + step.id } ) ) );
			}
		}

		controls.push( el( 'p', { class: 'llw-help-text llw-condition-note', text: __( 'If this is not true, the workflow stops for this person.', 'leadloop' ) } ) );

		return controls;
	}

	/* ---------------------------------------------------------------------
	 * Flow
	 * ------------------------------------------------------------------- */

	/**
	 * Builds what follows the last card: the empty state or the final "Add a step" button.
	 *
	 * @return {HTMLElement} End of the flow.
	 */
	function buildFlowEnd() {
		var index = state.workflow.steps.length;
		var isOpen = state.menuIndex === index;
		var addButton = el( 'button', {
			type: 'button',
			class: 'llw-button llw-add-step',
			'aria-haspopup': 'menu',
			'aria-expanded': isOpen ? 'true' : 'false',
			'data-focus-key': 'add-step',
			on: {
				click: function () {
					openMenu( index, 'add-step' );
				},
			},
		}, [ icon( 'plus' ), __( 'Add a step', 'leadloop' ) ] );

		return el( 'div', { class: 'llw-flow-end' + ( isOpen ? ' is-open' : '' ) }, [
			el( 'div', { class: 'llw-connector llw-connector--plain' } ),
			index ? null : el( 'div', { class: 'llw-card llw-empty' }, [
				el( 'p', { class: 'llw-empty-title', text: __( 'Nothing happens yet.', 'leadloop' ) } ),
				el( 'p', { class: 'llw-empty-text', text: __( 'Add the first step.', 'leadloop' ) } ),
			] ),
			el( 'div', { class: 'llw-add-wrap' }, [ addButton, isOpen ? buildMenu( index ) : null ] ),
		] );
	}

	/**
	 * Redraws the trigger and every step, keeping keyboard focus where it was.
	 */
	function renderFlow() {
		var active = document.activeElement;
		var focusKey = state.pendingFocus || ( active && root.contains( active ) ? active.dataset.focusKey : null );
		var target;
		var menu;

		state.pendingFocus = null;
		refs.steps = {};

		refs.trigger.textContent = '';
		refs.trigger.appendChild( buildTrigger() );

		refs.stepList.textContent = '';
		state.workflow.steps.forEach( function ( step, index ) {
			refs.stepList.appendChild( buildStep( step, index ) );
		} );

		refs.flowEnd.textContent = '';
		refs.flowEnd.appendChild( buildFlowEnd() );

		refreshMeta();

		if ( focusKey ) {
			target = findByFocusKey( focusKey );

			// A move button that became disabled cannot take focus; its step header can.
			if ( target && target.disabled ) {
				target = findByFocusKey( 'toggle:' + focusKey.split( ':' )[ 1 ] );
			}
			if ( target ) {
				target.focus();
			}
		}

		menu = root.querySelector( '.llw-menu' );

		if ( menu ) {
			menu.scrollIntoView( { block: 'nearest' } );
		}
	}

	function initSorting() {
		if ( ! window.Sortable ) {
			return;
		}

		window.Sortable.create( refs.stepList, {
			handle: '.llw-handle',
			draggable: '.llw-step-item',
			animation: 150,
			forceFallback: true,
			fallbackTolerance: 4,
			ghostClass: 'llw-ghost',
			chosenClass: 'llw-chosen',
			onStart: function () {
				root.classList.add( 'is-dragging' );
			},
			onEnd: function ( event ) {
				root.classList.remove( 'is-dragging' );
				state.menuIndex = null;
				moveStep( event.oldIndex, event.newIndex );
			},
		} );
	}

	/* ---------------------------------------------------------------------
	 * Start-up
	 * ------------------------------------------------------------------- */

	function bindGlobalEvents() {
		window.addEventListener( 'beforeunload', function ( event ) {
			if ( state.dirty ) {
				event.preventDefault();
				event.returnValue = '';
			}
		} );

		document.addEventListener( 'keydown', function ( event ) {
			if ( ( event.ctrlKey || event.metaKey ) && event.key.toLowerCase() === 's' ) {
				event.preventDefault();
				saveWorkflow();
			} else if ( event.key === 'Escape' && state.menuIndex !== null ) {
				closeMenu( true );
			} else if ( event.key === 'Escape' && ! refs.helpPopover.hidden ) {
				toggleHelp( false );
				refs.helpButton.focus();
			}
		} );

		document.addEventListener( 'click', function ( event ) {
			if ( ! refs.helpPopover.hidden && ! event.target.closest( '.llw-help' ) ) {
				toggleHelp( false );
			}
			if ( state.menuIndex !== null && ! event.target.closest( '.llw-menu, .llw-insert, .llw-add-step' ) ) {
				closeMenu( false );
			}
		} );
	}

	function init() {
		refs.trigger = el( 'div', { class: 'llw-trigger-slot' } );
		refs.stepList = el( 'ol', { class: 'llw-steps' } );
		refs.flowEnd = el( 'div', { class: 'llw-flow-end-slot' } );
		refs.flowWarnings = el( 'ul', { class: 'llw-warnings llw-flow-warnings', hidden: true } );
		refs.toast = el( 'div', { class: 'llw-toast', role: 'status', 'aria-live': 'polite', hidden: true } );

		root.appendChild( buildTopbar() );
		root.appendChild( el( 'main', { class: 'llw-flow' }, [ refs.flowWarnings, refs.trigger, refs.stepList, refs.flowEnd ] ) );
		root.appendChild( buildTagDatalist() );
		root.appendChild( refs.toast );

		updateSwitch();
		updateSaveUi();
		renderFlow();
		initSorting();
		bindGlobalEvents();
	}

	init();
} )();
