/**
 * LeadLoop front-end: live calculations and AJAX submission.
 */
( function () {
	'use strict';

	var settings = window.leadloopFrontend || { restUrl: '', i18n: {} };

	/**
	 * Evaluates a formula with + - * / and parentheses.
	 * Mirrors LeadLoop_Calculator on the server.
	 *
	 * @param {string} formula Formula containing {field_id} tokens.
	 * @param {Object} numbers Numeric value per field id.
	 * @return {number|null} Result, or null when the formula is invalid.
	 */
	function evaluateFormula( formula, numbers ) {
		var tokens = [];
		var pattern = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|\{([a-z0-9_]*)\}|([-+*\/()]))/y;
		var position = 0;
		var match;

		pattern.lastIndex = 0;
		while ( pattern.lastIndex < formula.length ) {
			if ( /^\s*$/.test( formula.slice( pattern.lastIndex ) ) ) {
				break;
			}
			match = pattern.exec( formula );
			if ( ! match ) {
				return null;
			}
			if ( match[ 1 ] !== undefined ) {
				tokens.push( parseFloat( match[ 1 ] ) );
			} else if ( match[ 2 ] !== undefined ) {
				tokens.push( Number( numbers[ match[ 2 ] ] ) || 0 );
			} else {
				tokens.push( match[ 3 ] );
			}
		}

		function parseExpression() {
			var value = parseTerm();
			while ( tokens[ position ] === '+' || tokens[ position ] === '-' ) {
				var operator = tokens[ position++ ];
				var right = parseTerm();
				value = operator === '+' ? value + right : value - right;
			}
			return value;
		}

		function parseTerm() {
			var value = parseFactor();
			while ( tokens[ position ] === '*' || tokens[ position ] === '/' ) {
				var operator = tokens[ position++ ];
				var right = parseFactor();
				if ( operator === '*' ) {
					value *= right;
				} else {
					value = right === 0 ? 0 : value / right;
				}
			}
			return value;
		}

		function parseFactor() {
			var token = tokens[ position++ ];
			if ( typeof token === 'number' ) {
				return token;
			}
			if ( token === '-' ) {
				return -parseFactor();
			}
			if ( token === '+' ) {
				return parseFactor();
			}
			if ( token === '(' ) {
				var value = parseExpression();
				if ( tokens[ position++ ] !== ')' ) {
					throw new Error( 'Missing closing parenthesis.' );
				}
				return value;
			}
			throw new Error( 'Unexpected token.' );
		}

		if ( ! tokens.length ) {
			return null;
		}

		try {
			var result = parseExpression();
			return position === tokens.length && isFinite( result ) ? result : null;
		} catch ( error ) {
			return null;
		}
	}

	/**
	 * Formats a result with a fixed number of decimals, rounding halves away
	 * from zero as number_format() does on the server.
	 *
	 * @param {number} value    Result of a calculation.
	 * @param {number} decimals Number of decimals.
	 * @return {string} Formatted number.
	 */
	function formatResult( value, decimals ) {
		var shifted = Number( Math.abs( value ) + 'e' + decimals );
		var rounded = Number( Math.round( shifted ) + 'e-' + decimals );

		// Very large values are written with an exponent and cannot be shifted this way.
		if ( ! isFinite( rounded ) ) {
			return value.toFixed( decimals );
		}

		return ( value < 0 && rounded !== 0 ? '-' : '' ) + rounded.toFixed( decimals );
	}

	/**
	 * Reads the current value of every field in a form.
	 *
	 * @param {HTMLFormElement} form Form element.
	 * @return {Object} Value per field id; checkbox groups return arrays.
	 */
	function readValues( form ) {
		var values = {};

		form.querySelectorAll( '.leadloop-field' ).forEach( function ( wrapper ) {
			var fieldId = wrapper.dataset.fieldId;
			var type = wrapper.dataset.fieldType;

			if ( type === 'calculation' ) {
				return;
			}

			if ( type === 'checkbox' ) {
				values[ fieldId ] = Array.prototype.map.call(
					wrapper.querySelectorAll( 'input:checked' ),
					function ( input ) {
						return input.value;
					}
				);
			} else if ( type === 'radio' ) {
				var checked = wrapper.querySelector( 'input:checked' );
				values[ fieldId ] = checked ? checked.value : '';
			} else {
				values[ fieldId ] = wrapper.querySelector( '.leadloop-input' ).value;
			}
		} );

		return values;
	}

	/**
	 * Recomputes every calculation field of a form.
	 *
	 * @param {HTMLFormElement} form   Form element.
	 * @param {Object}          config Form config from the data attribute.
	 */
	function updateCalculations( form, config ) {
		var values = readValues( form );
		var numbers = {};

		form.querySelectorAll( '.leadloop-field' ).forEach( function ( wrapper ) {
			var fieldId = wrapper.dataset.fieldId;
			var type = wrapper.dataset.fieldType;
			var optionValues = config.optionValues[ fieldId ] || {};

			if ( type === 'number' ) {
				numbers[ fieldId ] = parseFloat( values[ fieldId ] ) || 0;
			} else if ( type === 'checkbox' ) {
				numbers[ fieldId ] = values[ fieldId ].reduce( function ( total, label ) {
					return total + ( optionValues[ label ] || 0 );
				}, 0 );
			} else if ( type === 'select' || type === 'radio' ) {
				numbers[ fieldId ] = optionValues[ values[ fieldId ] ] || 0;
			} else if ( type === 'calculation' ) {
				var calculation = config.calculations.filter( function ( item ) {
					return item.id === fieldId;
				} )[ 0 ];
				var result = evaluateFormula( calculation.formula, numbers );

				result = result === null ? 0 : result;
				numbers[ fieldId ] = result;
				wrapper.querySelector( '.leadloop-calculation' ).textContent = calculation.prefix + formatResult( result, calculation.decimals );
			} else {
				numbers[ fieldId ] = 0;
			}
		} );
	}

	/**
	 * Shows field errors returned by the server.
	 *
	 * @param {HTMLFormElement} form   Form element.
	 * @param {Object}          errors Error message per field id.
	 */
	function showErrors( form, errors ) {
		var firstInvalid = null;

		form.querySelectorAll( '.leadloop-field' ).forEach( function ( wrapper ) {
			var message = errors[ wrapper.dataset.fieldId ] || '';
			var errorElement = wrapper.querySelector( '.leadloop-error' );
			var control = wrapper.querySelector( '.leadloop-input, input' );

			wrapper.classList.toggle( 'has-error', message !== '' );
			errorElement.textContent = message;
			errorElement.hidden = message === '';

			if ( control ) {
				if ( message ) {
					control.setAttribute( 'aria-invalid', 'true' );
				} else {
					control.removeAttribute( 'aria-invalid' );
				}
				if ( message && ! firstInvalid ) {
					firstInvalid = control;
				}
			}
		} );

		if ( firstInvalid ) {
			firstInvalid.focus();
		}
	}

	/**
	 * Shows the form-level status message.
	 *
	 * @param {HTMLFormElement} form    Form element.
	 * @param {string}          text    Message text.
	 * @param {string}          variant "success" or "error".
	 */
	function showMessage( form, text, variant ) {
		var messageElement = form.querySelector( '.leadloop-message' );

		messageElement.textContent = text;
		messageElement.className = 'leadloop-message is-' + variant;
		messageElement.hidden = text === '';
	}

	/**
	 * Fetches a fresh submission nonce.
	 *
	 * @return {Promise<string>} Nonce.
	 */
	function fetchToken() {
		return fetch( settings.restUrl + 'token', { credentials: 'same-origin', cache: 'no-store' } )
			.then( function ( response ) {
				return response.json();
			} )
			.then( function ( data ) {
				return data.nonce || '';
			} );
	}

	/**
	 * Sends the submission. Retries once with a new nonce if the first one expired.
	 *
	 * @param {HTMLFormElement} form       Form element.
	 * @param {Object}          config     Form config.
	 * @param {boolean}         isRetry    Whether this is the retry attempt.
	 * @return {Promise<Object>} Response status and body.
	 */
	function sendSubmission( form, config, isRetry ) {
		return fetchToken()
			.then( function ( nonce ) {
				return fetch( settings.restUrl + 'submit/' + config.formId, {
					method: 'POST',
					credentials: 'same-origin',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( {
						nonce: nonce,
						website: form.elements.leadloop_website.value,
						page_url: window.location.href,
						fields: readValues( form ),
					} ),
				} );
			} )
			.then( function ( response ) {
				return response.json().then( function ( body ) {
					return { status: response.status, body: body };
				} );
			} )
			.then( function ( result ) {
				if ( result.status === 403 && result.body.code === 'leadloop_invalid_token' && ! isRetry ) {
					return sendSubmission( form, config, true );
				}
				return result;
			} );
	}

	/**
	 * Wires up one form.
	 *
	 * @param {HTMLFormElement} form Form element.
	 */
	function initForm( form ) {
		var config = JSON.parse( form.dataset.leadloopConfig );
		var submitButton = form.querySelector( '.leadloop-submit' );
		var submitLabel = submitButton.textContent;

		// Clear a field's error as soon as the visitor starts correcting it.
		[ 'input', 'change' ].forEach( function ( eventName ) {
			form.addEventListener( eventName, function ( event ) {
				var wrapper = event.target.closest( '.leadloop-field.has-error' );

				if ( wrapper ) {
					wrapper.classList.remove( 'has-error' );
					wrapper.querySelector( '.leadloop-error' ).hidden = true;
					event.target.removeAttribute( 'aria-invalid' );
				}
			} );
		} );

		if ( config.calculations.length ) {
			form.addEventListener( 'input', function () {
				updateCalculations( form, config );
			} );
			form.addEventListener( 'change', function () {
				updateCalculations( form, config );
			} );
			updateCalculations( form, config );
		}

		form.addEventListener( 'submit', function ( event ) {
			event.preventDefault();

			if ( submitButton.disabled ) {
				return;
			}

			submitButton.disabled = true;
			submitButton.textContent = settings.i18n.sending;
			showMessage( form, '', 'error' );

			sendSubmission( form, config, false )
				.then( function ( result ) {
					if ( result.body.success ) {
						showErrors( form, {} );
						form.querySelector( '.leadloop-fields' ).hidden = true;
						form.querySelector( '.leadloop-actions' ).hidden = true;
						showMessage( form, result.body.message, 'success' );
					} else if ( result.body.errors ) {
						showErrors( form, result.body.errors );
						showMessage( form, settings.i18n.fix, 'error' );
					} else {
						showMessage( form, result.body.message || settings.i18n.failed, 'error' );
					}
				} )
				.catch( function () {
					showMessage( form, settings.i18n.failed, 'error' );
				} )
				.then( function () {
					submitButton.disabled = false;
					submitButton.textContent = submitLabel;
				} );
		} );
	}

	function init() {
		document.querySelectorAll( '.leadloop-form' ).forEach( function ( form ) {
			if ( ! form.dataset.leadloopReady ) {
				form.dataset.leadloopReady = '1';
				initForm( form );
			}
		} );
	}

	if ( document.readyState === 'loading' ) {
		document.addEventListener( 'DOMContentLoaded', init );
	} else {
		init();
	}
} )();
