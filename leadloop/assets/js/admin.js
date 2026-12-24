/**
 * LeadLoop admin: shortcode copy buttons, help popover and delete confirmations.
 */
( function () {
	'use strict';

	var COPIED_LABEL_DURATION = 2000;

	/**
	 * Copies the value of an input to the clipboard.
	 *
	 * @param {HTMLInputElement} input Input holding the text.
	 * @return {Promise} Resolves when the text is copied.
	 */
	function copyInputValue( input ) {
		if ( navigator.clipboard && window.isSecureContext ) {
			return navigator.clipboard.writeText( input.value );
		}

		input.select();

		return document.execCommand( 'copy' ) ? Promise.resolve() : Promise.reject();
	}

	function initCopyButtons() {
		document.querySelectorAll( '.leadloop-admin [data-leadloop-copy]' ).forEach( function ( button ) {
			var defaultLabel = button.textContent;

			button.addEventListener( 'click', function () {
				var input = document.getElementById( button.dataset.leadloopCopy );

				copyInputValue( input ).then(
					function () {
						button.textContent = button.dataset.copiedLabel;
						button.classList.add( 'is-copied' );

						window.setTimeout( function () {
							button.textContent = defaultLabel;
							button.classList.remove( 'is-copied' );
						}, COPIED_LABEL_DURATION );
					},
					function () {
						input.select();
					}
				);
			} );
		} );

		document.querySelectorAll( '.leadloop-admin .leadloop-shortcode__input' ).forEach( function ( input ) {
			input.addEventListener( 'focus', function () {
				input.select();
			} );
		} );
	}

	function initHelpPopover() {
		var toggle = document.querySelector( '.leadloop-admin .leadloop-help__toggle' );

		if ( ! toggle ) {
			return;
		}

		var popover = document.getElementById( toggle.getAttribute( 'aria-controls' ) );

		function setOpen( isOpen ) {
			toggle.setAttribute( 'aria-expanded', isOpen ? 'true' : 'false' );
			popover.hidden = ! isOpen;
		}

		toggle.addEventListener( 'click', function () {
			setOpen( popover.hidden );
		} );

		document.addEventListener( 'keydown', function ( event ) {
			if ( event.key === 'Escape' && ! popover.hidden ) {
				setOpen( false );
				toggle.focus();
			}
		} );

		document.addEventListener( 'click', function ( event ) {
			if ( ! popover.hidden && ! toggle.contains( event.target ) && ! popover.contains( event.target ) ) {
				setOpen( false );
			}
		} );
	}

	function initConfirmations() {
		document.querySelectorAll( '.leadloop-admin [data-leadloop-confirm]' ).forEach( function ( link ) {
			link.addEventListener( 'click', function ( event ) {
				if ( ! window.confirm( link.dataset.leadloopConfirm ) ) {
					event.preventDefault();
				}
			} );
		} );

		document.querySelectorAll( '.leadloop-admin [data-leadloop-bulk-confirm]' ).forEach( function ( form ) {
			form.addEventListener( 'submit', function ( event ) {
				var selector = event.submitter ? event.submitter.previousElementSibling : null;
				var isDelete = selector && selector.tagName === 'SELECT' && selector.value === 'delete';
				var hasSelection = form.querySelector( 'input[type="checkbox"][name$="[]"]:checked' ) !== null;

				if ( isDelete && hasSelection && ! window.confirm( form.dataset.leadloopBulkConfirm ) ) {
					event.preventDefault();
				}
			} );
		} );
	}

	function init() {
		initCopyButtons();
		initHelpPopover();
		initConfirmations();
	}

	if ( document.readyState === 'loading' ) {
		document.addEventListener( 'DOMContentLoaded', init );
	} else {
		init();
	}
} )();
