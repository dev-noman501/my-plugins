<?php
/**
 * Validates and sanitizes submitted values against a form's fields.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Turns raw submitted values into a clean entry or a list of errors.
 */
class LeadLoop_Validator {

	const MAX_TEXT_LENGTH     = 1000;
	const MAX_TEXTAREA_LENGTH = 10000;

	/**
	 * Validates submitted values.
	 *
	 * @param array $form       Form data from LeadLoop_Forms::get().
	 * @param array $raw_values Submitted values keyed by field id.
	 * @return array {
	 *     @type array $errors Error message per field id.
	 *     @type array $entry  Clean answers: id, label, type, value.
	 * }
	 */
	public static function process( array $form, array $raw_values ) {
		$errors  = array();
		$entry   = array();
		$numbers = array();

		foreach ( $form['fields'] as $field ) {
			$field_id = $field['id'];
			$raw      = $raw_values[ $field_id ] ?? '';

			if ( 'calculation' === $field['type'] ) {
				$result               = LeadLoop_Calculator::evaluate( $field['formula'], $numbers );
				$result               = null === $result ? 0.0 : $result;
				$numbers[ $field_id ] = $result;
				$value                = $field['prefix'] . number_format( $result, $field['decimals'], '.', '' );
			} else {
				$checked = self::check_field( $field, $raw );
				$value   = $checked['value'];

				$numbers[ $field_id ] = $checked['number'];

				if ( '' !== $checked['error'] ) {
					$errors[ $field_id ] = $checked['error'];
				} elseif ( '' === $value && ! empty( $field['required'] ) ) {
					$errors[ $field_id ] = __( 'This field is required.', 'leadloop' );
				}
			}

			$entry[] = array(
				'id'    => $field_id,
				'label' => '' !== $field['label'] ? $field['label'] : $field_id,
				'type'  => $field['type'],
				'value' => $value,
			);
		}

		return array(
			'errors' => $errors,
			'entry'  => $entry,
		);
	}

	/**
	 * Validates one field.
	 *
	 * @param array $field Field definition.
	 * @param mixed $raw   Submitted value.
	 * @return array Clean value, its numeric value for calculations and an error message.
	 */
	private static function check_field( array $field, $raw ) {
		$result = array(
			'value'  => '',
			'number' => 0.0,
			'error'  => '',
		);

		if ( 'checkbox' === $field['type'] ) {
			return self::check_choices( $field, is_array( $raw ) ? $raw : array(), $result );
		}

		if ( ! is_scalar( $raw ) ) {
			return $result;
		}

		$raw = trim( (string) $raw );

		if ( '' === $raw ) {
			return $result;
		}

		switch ( $field['type'] ) {
			case 'email':
				$result['value'] = sanitize_email( $raw );
				if ( ! is_email( $result['value'] ) ) {
					$result['error'] = __( 'Please enter a valid email address.', 'leadloop' );
				}
				break;

			case 'tel':
				$result['value'] = sanitize_text_field( $raw );
				if ( ! preg_match( '/^[0-9+()\-.\s]{5,25}$/', $result['value'] ) ) {
					$result['error'] = __( 'Please enter a valid phone number.', 'leadloop' );
				}
				break;

			case 'number':
				$result = self::check_number( $field, $raw, $result );
				break;

			case 'date':
				$parts = explode( '-', $raw );
				if ( preg_match( '/^\d{4}-\d{2}-\d{2}$/', $raw ) && checkdate( (int) $parts[1], (int) $parts[2], (int) $parts[0] ) ) {
					$result['value'] = $raw;
				} else {
					$result['error'] = __( 'Please enter a valid date.', 'leadloop' );
				}
				break;

			case 'select':
			case 'radio':
				$result = self::check_choices( $field, array( $raw ), $result );
				break;

			case 'textarea':
				$result['value'] = mb_substr( sanitize_textarea_field( $raw ), 0, self::MAX_TEXTAREA_LENGTH );
				break;

			default:
				$result['value'] = mb_substr( sanitize_text_field( $raw ), 0, self::MAX_TEXT_LENGTH );
		}

		return $result;
	}

	/**
	 * Validates a number against the field's optional range.
	 *
	 * @param array  $field  Field definition.
	 * @param string $raw    Submitted value.
	 * @param array  $result Result to fill.
	 * @return array
	 */
	private static function check_number( array $field, $raw, array $result ) {
		if ( ! is_numeric( $raw ) || ! is_finite( (float) $raw ) ) {
			$result['error'] = __( 'Please enter a number.', 'leadloop' );
			return $result;
		}

		$number = (float) $raw;

		if ( '' !== $field['min'] && $number < (float) $field['min'] ) {
			/* translators: %s: minimum allowed number. */
			$result['error'] = sprintf( __( 'Please enter a number of %s or more.', 'leadloop' ), $field['min'] );
		} elseif ( '' !== $field['max'] && $number > (float) $field['max'] ) {
			/* translators: %s: maximum allowed number. */
			$result['error'] = sprintf( __( 'Please enter a number of %s or less.', 'leadloop' ), $field['max'] );
		}

		$result['value']  = (string) ( $raw + 0 );
		$result['number'] = $number;

		return $result;
	}

	/**
	 * Validates selected choices against the field's options.
	 *
	 * @param array $field    Field definition.
	 * @param array $selected Submitted option labels.
	 * @param array $result   Result to fill.
	 * @return array
	 */
	private static function check_choices( array $field, array $selected, array $result ) {
		$labels = array();

		foreach ( $field['options'] as $option ) {
			if ( in_array( $option['label'], $selected, true ) ) {
				$labels[]          = $option['label'];
				$result['number'] += is_numeric( $option['value'] ) ? (float) $option['value'] : 0.0;
			}
		}

		$unknown = array_diff( array_filter( $selected, 'is_string' ), $labels );

		if ( count( $labels ) !== count( $selected ) || $unknown ) {
			$result['error']  = __( 'Please choose a valid option.', 'leadloop' );
			$result['number'] = 0.0;
			return $result;
		}

		$result['value'] = implode( ', ', $labels );

		return $result;
	}
}
