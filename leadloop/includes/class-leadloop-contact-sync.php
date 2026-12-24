<?php
/**
 * Turns a form submission into a contact.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Creates or updates the contact behind a submission and applies the form's tags.
 */
class LeadLoop_Contact_Sync {

	/**
	 * Field type that feeds each contact detail.
	 */
	const DETAIL_FIELD_TYPES = array(
		'name'  => 'text',
		'email' => 'email',
		'phone' => 'tel',
	);

	/**
	 * Saves the person behind a submission as a contact.
	 *
	 * @param array $form  Form data from LeadLoop_Forms::get().
	 * @param array $entry Clean answers from LeadLoop_Validator.
	 * @return int Contact ID, or 0 when contacts are off or the entry has no email or phone.
	 */
	public static function from_submission( array $form, array $entry ) {
		$settings = $form['settings'];

		if ( empty( $settings['contact_enabled'] ) ) {
			return 0;
		}

		$details = array();

		foreach ( self::DETAIL_FIELD_TYPES as $detail => $field_type ) {
			$details[ $detail ] = self::answer( $entry, $settings[ 'contact_' . $detail . '_field' ] ?? '', $field_type );
		}

		$contact = LeadLoop_Contacts::upsert( $details );

		if ( $contact['id'] ) {
			LeadLoop_Tags::add_names_to_contact( $contact['id'], LeadLoop_Tags::parse_names( $settings['contact_tags'] ?? '' ) );
		}

		return $contact['id'];
	}

	/**
	 * Returns the answer that feeds a contact detail.
	 *
	 * Uses the field chosen in the form settings, or the first field of the
	 * matching type when the setting is left on automatic.
	 *
	 * @param array  $entry      Clean answers.
	 * @param string $field_id   Chosen field ID, or an empty string for automatic.
	 * @param string $field_type Field type to fall back to.
	 * @return string
	 */
	private static function answer( array $entry, $field_id, $field_type ) {
		foreach ( $entry as $answer ) {
			$is_match = '' !== $field_id ? $answer['id'] === $field_id : $answer['type'] === $field_type;

			if ( $is_match ) {
				return (string) $answer['value'];
			}
		}

		return '';
	}
}
