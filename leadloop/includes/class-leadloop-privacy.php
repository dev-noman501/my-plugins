<?php
/**
 * Connects contacts and their submissions to the WordPress privacy tools
 * (Tools > Export Personal Data and Tools > Erase Personal Data).
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Personal data exporter, eraser and privacy policy text.
 */
class LeadLoop_Privacy {

	/**
	 * Hooks into the privacy tools.
	 */
	public static function register() {
		add_filter( 'wp_privacy_personal_data_exporters', array( __CLASS__, 'add_exporter' ) );
		add_filter( 'wp_privacy_personal_data_erasers', array( __CLASS__, 'add_eraser' ) );
		add_action( 'admin_init', array( __CLASS__, 'add_policy_content' ) );
	}

	/**
	 * Registers the exporter.
	 *
	 * @param array $exporters Registered exporters.
	 * @return array
	 */
	public static function add_exporter( $exporters ) {
		$exporters['leadloop'] = array(
			'exporter_friendly_name' => __( 'LeadLoop contact and form submissions', 'leadloop' ),
			'callback'               => array( __CLASS__, 'export' ),
		);

		return $exporters;
	}

	/**
	 * Registers the eraser.
	 *
	 * @param array $erasers Registered erasers.
	 * @return array
	 */
	public static function add_eraser( $erasers ) {
		$erasers['leadloop'] = array(
			'eraser_friendly_name' => __( 'LeadLoop contact and form submissions', 'leadloop' ),
			'callback'             => array( __CLASS__, 'erase' ),
		);

		return $erasers;
	}

	/**
	 * Exports the contact with this email address, the submissions linked to
	 * it and the submissions that contain the address.
	 *
	 * @param string $email_address Email address of the request.
	 * @return array Export items and whether the export is finished.
	 */
	public static function export( $email_address ) {
		$items   = array();
		$contact = LeadLoop_Contacts::find_by_email( $email_address );

		if ( $contact ) {
			$items[] = array(
				'group_id'    => 'leadloop-contact',
				'group_label' => __( 'LeadLoop contact', 'leadloop' ),
				'item_id'     => 'leadloop-contact-' . $contact['id'],
				'data'        => array(
					self::pair( __( 'Name', 'leadloop' ), $contact['name'] ),
					self::pair( __( 'Email', 'leadloop' ), $contact['email'] ),
					self::pair( __( 'Phone', 'leadloop' ), $contact['phone'] ),
					self::pair( __( 'Tags', 'leadloop' ), implode( ', ', wp_list_pluck( LeadLoop_Tags::for_contact( $contact['id'] ), 'name' ) ) ),
					self::pair( __( 'Added', 'leadloop' ), $contact['created_at'] ),
				),
			);
		}

		foreach ( self::submissions( $email_address, $contact ) as $submission ) {
			$form = LeadLoop_Forms::get( $submission['form_id'] );
			$data = array(
				self::pair( __( 'Form', 'leadloop' ), $form ? $form['title'] : '' ),
				self::pair( __( 'Submitted', 'leadloop' ), $submission['created_at'] ),
				self::pair( __( 'Page', 'leadloop' ), $submission['page_url'] ),
			);

			foreach ( $submission['entry'] as $answer ) {
				$value  = $answer['value'] ?? '';
				$data[] = self::pair( (string) ( $answer['label'] ?? '' ), is_array( $value ) ? implode( ', ', $value ) : (string) $value );
			}

			$items[] = array(
				'group_id'    => 'leadloop-submissions',
				'group_label' => __( 'LeadLoop form submissions', 'leadloop' ),
				'item_id'     => 'leadloop-submission-' . $submission['id'],
				'data'        => $data,
			);
		}

		return array(
			'data' => $items,
			'done' => true,
		);
	}

	/**
	 * Erases the contact with this email address, its tags, its workflow
	 * history, the submissions linked to it and the submissions that contain
	 * the address.
	 *
	 * @param string $email_address Email address of the request.
	 * @return array Result in the format the privacy tools expect.
	 */
	public static function erase( $email_address ) {
		$contact        = LeadLoop_Contacts::find_by_email( $email_address );
		$submission_ids = wp_list_pluck( self::submissions( $email_address, $contact ), 'id' );

		if ( $submission_ids ) {
			LeadLoop_Submissions::delete( $submission_ids );
		}

		if ( $contact ) {
			LeadLoop_Contacts::delete( array( $contact['id'] ) );
		}

		return array(
			'items_removed'  => $contact || $submission_ids,
			'items_retained' => false,
			'messages'       => array(),
			'done'           => true,
		);
	}

	/**
	 * Suggests text for the site's privacy policy.
	 */
	public static function add_policy_content() {
		if ( ! function_exists( 'wp_add_privacy_policy_content' ) ) {
			return;
		}

		$content = '<p>' . esc_html__( 'When you send one of our forms, we store the answers you entered, the address of the page the form was on, and the date and time. If you gave an email address or a phone number, we also keep a contact record with your name, email address and phone number, the tags assigned to it and a history of the automatic follow-up messages sent to you.', 'leadloop' ) . '</p>'
			. '<p>' . esc_html__( 'To stop one person from sending a form too often, a one-way hash of the visitor IP address is kept for a short time. The IP address itself is not stored.', 'leadloop' ) . '</p>'
			. '<p>' . esc_html__( 'You can ask us for a copy of this data, or ask us to delete it.', 'leadloop' ) . '</p>';

		wp_add_privacy_policy_content( 'LeadLoop', wp_kses_post( $content ) );
	}

	/**
	 * Collects the submissions that belong to an email address: those linked
	 * to its contact and those in which an email field holds the address.
	 *
	 * @param string     $email_address Email address of the request.
	 * @param array|null $contact       Contact with that address, if any.
	 * @return array Submissions, each listed once.
	 */
	private static function submissions( $email_address, $contact ) {
		$submissions = array();
		$linked      = $contact ? LeadLoop_Submissions::for_contact( $contact['id'] ) : array();

		foreach ( array_merge( $linked, LeadLoop_Submissions::with_email( $email_address ) ) as $submission ) {
			$submissions[ $submission['id'] ] = $submission;
		}

		return array_values( $submissions );
	}

	/**
	 * Builds one name and value pair of an export item.
	 *
	 * @param string $name  Label.
	 * @param string $value Value.
	 * @return array
	 */
	private static function pair( $name, $value ) {
		return array(
			'name'  => $name,
			'value' => $value,
		);
	}
}
