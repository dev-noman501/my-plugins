<?php
/**
 * Stores and loads forms.
 *
 * A form is a private post; its fields and settings live in post meta.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Form repository and schema sanitizer.
 */
class LeadLoop_Forms {

	const POST_TYPE     = 'leadloop_form';
	const META_FIELDS   = '_leadloop_fields';
	const META_SETTINGS = '_leadloop_settings';
	const MAX_FIELDS    = 100;
	const MAX_OPTIONS   = 200;

	/**
	 * Smallest and largest value in pixels of each style size.
	 */
	const STYLE_LIMITS = array(
		'radius'    => array( 0, 50 ),
		'font_size' => array( 10, 40 ),
		'gap'       => array( 0, 80 ),
		'max_width' => array( 240, 2000 ),
	);

	/**
	 * Registers the private post type that holds forms.
	 */
	public static function register_post_type() {
		register_post_type(
			self::POST_TYPE,
			array(
				'labels'       => array( 'name' => __( 'Forms', 'leadloop' ) ),
				'public'       => false,
				'show_ui'      => false,
				'show_in_rest' => false,
				'supports'     => array( 'title' ),
				'rewrite'      => false,
				'query_var'    => false,
				'can_export'   => true,
			)
		);
	}

	/**
	 * Default form settings.
	 *
	 * @return array
	 */
	public static function default_settings() {
		return array(
			'submit_label'        => __( 'Submit', 'leadloop' ),
			'success_message'     => __( 'Thank you. Your submission has been received.', 'leadloop' ),
			'notify_enabled'      => true,
			'notify_to'           => '',
			'notify_subject'      => __( 'New submission: {form_title}', 'leadloop' ),
			'reply_enabled'       => false,
			'reply_field'         => '',
			'reply_subject'       => __( 'We received your submission', 'leadloop' ),
			'reply_message'       => __( "Hello,\n\nThank you for contacting us. Here is a copy of what you sent:\n\n{all_fields}", 'leadloop' ),
			'contact_enabled'     => true,
			'contact_tags'        => '',
			'contact_name_field'  => '',
			'contact_email_field' => '',
			'contact_phone_field' => '',
			'style'               => array(
				'accent'       => '#2563eb',
				'button_text'  => '#ffffff',
				'label_color'  => '#1f2937',
				'text_color'   => '#111827',
				'input_bg'     => '#ffffff',
				'border_color' => '#d1d5db',
				'radius'       => 8,
				'font_size'    => 16,
				'gap'          => 18,
				'max_width'    => 720,
				'button_full'  => false,
			),
		);
	}

	/**
	 * Loads a form.
	 *
	 * @param int $form_id Form post ID.
	 * @return array|null Form data, or null when it does not exist.
	 */
	public static function get( $form_id ) {
		$post = get_post( (int) $form_id );

		if ( ! $post || self::POST_TYPE !== $post->post_type || 'publish' !== $post->post_status ) {
			return null;
		}

		$fields   = get_post_meta( $post->ID, self::META_FIELDS, true );
		$settings = get_post_meta( $post->ID, self::META_SETTINGS, true );

		return array(
			'id'       => (int) $post->ID,
			'title'    => $post->post_title,
			'fields'   => is_array( $fields ) ? $fields : array(),
			'settings' => self::merge_settings( is_array( $settings ) ? $settings : array() ),
		);
	}

	/**
	 * Lists all forms, newest first.
	 *
	 * @return WP_Post[]
	 */
	public static function all() {
		return get_posts(
			array(
				'post_type'      => self::POST_TYPE,
				'post_status'    => 'publish',
				'posts_per_page' => -1,
				'orderby'        => 'date',
				'order'          => 'DESC',
			)
		);
	}

	/**
	 * Creates or updates a form.
	 *
	 * @param int    $form_id  Form ID, or 0 to create a new form.
	 * @param string $title    Form title.
	 * @param mixed  $fields   Raw field list from the builder.
	 * @param mixed  $settings Raw settings from the builder.
	 * @return int|WP_Error Form ID on success.
	 */
	public static function save( $form_id, $title, $fields, $settings ) {
		$form_id = (int) $form_id;
		$title   = sanitize_text_field( $title );

		if ( '' === $title ) {
			$title = __( 'Untitled form', 'leadloop' );
		}

		if ( $form_id && ! self::get( $form_id ) ) {
			return new WP_Error( 'leadloop_form_not_found', __( 'Form not found.', 'leadloop' ), array( 'status' => 404 ) );
		}

		$post_data = array(
			'post_type'   => self::POST_TYPE,
			'post_status' => 'publish',
			'post_title'  => wp_slash( $title ),
		);

		if ( $form_id ) {
			$post_data['ID'] = $form_id;
			$result          = wp_update_post( $post_data, true );
		} else {
			$result = wp_insert_post( $post_data, true );
		}

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		$clean_fields = self::sanitize_fields( $fields );

		update_post_meta( $result, self::META_FIELDS, wp_slash( $clean_fields ) );
		update_post_meta( $result, self::META_SETTINGS, wp_slash( self::sanitize_settings( $settings, $clean_fields ) ) );

		return (int) $result;
	}

	/**
	 * Permanently deletes a form and its submissions.
	 *
	 * @param int $form_id Form ID.
	 * @return bool
	 */
	public static function delete( $form_id ) {
		if ( ! self::get( $form_id ) ) {
			return false;
		}

		LeadLoop_Submissions::delete_by_form( $form_id );

		return (bool) wp_delete_post( (int) $form_id, true );
	}

	/**
	 * Sanitizes the field list sent by the builder.
	 *
	 * @param mixed $raw_fields Raw field list.
	 * @return array
	 */
	public static function sanitize_fields( $raw_fields ) {
		$clean    = array();
		$used_ids = array();

		if ( ! is_array( $raw_fields ) ) {
			return $clean;
		}

		foreach ( array_slice( $raw_fields, 0, self::MAX_FIELDS ) as $raw ) {
			if ( ! is_array( $raw ) ) {
				continue;
			}

			$raw = self::scalars_only( $raw, 'options' );

			if ( empty( $raw['type'] ) || ! LeadLoop_Field_Types::exists( $raw['type'] ) ) {
				continue;
			}

			$type = $raw['type'];
			$id   = self::unique_field_id( $raw['id'] ?? '', $type, $used_ids );

			$used_ids[] = $id;

			$field = array(
				'id'    => $id,
				'type'  => $type,
				'label' => self::plain_text( $raw['label'] ?? '' ),
				'help'  => self::plain_text( $raw['help'] ?? '' ),
				'width' => ( isset( $raw['width'] ) && 'half' === $raw['width'] ) ? 'half' : 'full',
			);

			if ( LeadLoop_Field_Types::supports( $type, 'required' ) ) {
				$field['required'] = ! empty( $raw['required'] );
			}

			if ( LeadLoop_Field_Types::supports( $type, 'placeholder' ) ) {
				$field['placeholder'] = self::plain_text( $raw['placeholder'] ?? '' );
			}

			if ( LeadLoop_Field_Types::supports( $type, 'default' ) ) {
				$field['default'] = sanitize_text_field( $raw['default'] ?? '' );
			}

			if ( LeadLoop_Field_Types::supports( $type, 'range' ) ) {
				$field['min'] = self::sanitize_optional_number( $raw['min'] ?? '' );
				$field['max'] = self::sanitize_optional_number( $raw['max'] ?? '' );
			}

			if ( LeadLoop_Field_Types::supports( $type, 'options' ) ) {
				$field['options'] = self::sanitize_options( $raw['options'] ?? array() );
			}

			if ( LeadLoop_Field_Types::supports( $type, 'formula' ) ) {
				$field['formula']  = self::sanitize_formula( $raw['formula'] ?? '' );
				$field['decimals'] = min( 4, absint( $raw['decimals'] ?? 2 ) );
				$field['prefix']   = sanitize_text_field( $raw['prefix'] ?? '' );
			}

			$clean[] = $field;
		}

		return $clean;
	}

	/**
	 * Sanitizes the form settings sent by the builder.
	 *
	 * @param mixed $raw    Raw settings.
	 * @param array $fields Sanitized fields, used to validate field references.
	 * @return array
	 */
	public static function sanitize_settings( $raw, array $fields ) {
		$defaults = self::default_settings();
		$raw      = is_array( $raw ) ? self::scalars_only( $raw, 'style' ) : array();

		$field_ids_by_type = array();
		foreach ( $fields as $field ) {
			$field_ids_by_type[ $field['type'] ][] = $field['id'];
		}

		$email_field_ids = $field_ids_by_type['email'] ?? array();
		$reply_field     = sanitize_key( $raw['reply_field'] ?? '' );

		$settings = array(
			'submit_label'    => sanitize_text_field( $raw['submit_label'] ?? $defaults['submit_label'] ),
			'success_message' => '' !== trim( (string) ( $raw['success_message'] ?? '' ) ) ? sanitize_textarea_field( $raw['success_message'] ) : $defaults['success_message'],
			'notify_enabled'  => ! empty( $raw['notify_enabled'] ),
			'notify_to'       => self::sanitize_email_list( $raw['notify_to'] ?? '' ),
			'notify_subject'  => sanitize_text_field( $raw['notify_subject'] ?? $defaults['notify_subject'] ),
			'reply_enabled'   => ! empty( $raw['reply_enabled'] ),
			'reply_field'     => in_array( $reply_field, $email_field_ids, true ) ? $reply_field : '',
			'reply_subject'   => sanitize_text_field( $raw['reply_subject'] ?? $defaults['reply_subject'] ),
			'reply_message'   => sanitize_textarea_field( $raw['reply_message'] ?? $defaults['reply_message'] ),
			'contact_enabled' => ! isset( $raw['contact_enabled'] ) || ! empty( $raw['contact_enabled'] ),
			'contact_tags'    => implode( ', ', LeadLoop_Tags::parse_names( $raw['contact_tags'] ?? '' ) ),
			'style'           => array(),
		);

		// A contact detail may only point at a field of the matching type; empty means "pick automatically".
		foreach ( LeadLoop_Contact_Sync::DETAIL_FIELD_TYPES as $detail => $field_type ) {
			$key              = 'contact_' . $detail . '_field';
			$field_id         = sanitize_key( $raw[ $key ] ?? '' );
			$settings[ $key ] = in_array( $field_id, $field_ids_by_type[ $field_type ] ?? array(), true ) ? $field_id : '';
		}

		if ( '' === $settings['submit_label'] ) {
			$settings['submit_label'] = $defaults['submit_label'];
		}

		$raw_style = isset( $raw['style'] ) && is_array( $raw['style'] ) ? self::scalars_only( $raw['style'] ) : array();

		foreach ( $defaults['style'] as $key => $default ) {
			if ( is_bool( $default ) ) {
				$settings['style'][ $key ] = ! empty( $raw_style[ $key ] );
			} elseif ( is_int( $default ) ) {
				list( $minimum, $maximum ) = self::STYLE_LIMITS[ $key ];
				$settings['style'][ $key ] = isset( $raw_style[ $key ] ) ? min( $maximum, max( $minimum, absint( $raw_style[ $key ] ) ) ) : $default;
			} else {
				$color                     = sanitize_hex_color( $raw_style[ $key ] ?? '' );
				$settings['style'][ $key ] = $color ? $color : $default;
			}
		}

		return $settings;
	}

	/**
	 * Fills missing settings with defaults.
	 *
	 * @param array $settings Stored settings.
	 * @return array
	 */
	private static function merge_settings( array $settings ) {
		$defaults        = self::default_settings();
		$merged          = array_merge( $defaults, $settings );
		$merged['style'] = array_merge( $defaults['style'], isset( $settings['style'] ) && is_array( $settings['style'] ) ? $settings['style'] : array() );

		return $merged;
	}

	/**
	 * Drops the values that are not plain text, numbers or booleans, so the
	 * sanitizers never receive a nested array where they expect one value.
	 *
	 * @param array  $raw      Raw data from the builder.
	 * @param string $list_key Key that may hold a list and is kept as it is.
	 * @return array
	 */
	private static function scalars_only( array $raw, $list_key = '' ) {
		foreach ( $raw as $key => $value ) {
			if ( ! is_scalar( $value ) && $key !== $list_key ) {
				unset( $raw[ $key ] );
			}
		}

		return $raw;
	}

	/**
	 * Builds a field id that is safe to use in formulas and unique in the form.
	 *
	 * @param string $raw_id   Requested id.
	 * @param string $type     Field type, used as the fallback base.
	 * @param array  $used_ids Ids already taken.
	 * @return string
	 */
	private static function unique_field_id( $raw_id, $type, array $used_ids ) {
		$base = preg_replace( '/[^a-z0-9_]/', '', strtolower( (string) $raw_id ) );

		if ( '' === $base || ! preg_match( '/^[a-z]/', $base ) ) {
			$base = $type;
		}

		$base      = substr( $base, 0, 40 );
		$candidate = $base;
		$suffix    = 2;

		while ( in_array( $candidate, $used_ids, true ) ) {
			$candidate = $base . '_' . $suffix;
			++$suffix;
		}

		return $candidate;
	}

	/**
	 * Cleans a single line of text shown to visitors.
	 *
	 * Stored as plain text, so a "<" stays a "<"; every output escapes it.
	 *
	 * @param mixed $value Raw text.
	 * @return string
	 */
	private static function plain_text( $value ) {
		return wp_specialchars_decode( sanitize_text_field( $value ), ENT_QUOTES );
	}

	/**
	 * Sanitizes the options of a choice field.
	 *
	 * @param mixed $raw_options Raw options.
	 * @return array Options with "label" and "value".
	 */
	private static function sanitize_options( $raw_options ) {
		$options = array();

		if ( ! is_array( $raw_options ) ) {
			return $options;
		}

		foreach ( array_slice( $raw_options, 0, self::MAX_OPTIONS ) as $raw ) {
			if ( ! is_array( $raw ) ) {
				continue;
			}

			$raw   = self::scalars_only( $raw );
			$label = self::plain_text( $raw['label'] ?? '' );

			if ( '' === $label || isset( $options[ $label ] ) ) {
				continue;
			}

			$value             = sanitize_text_field( $raw['value'] ?? '' );
			$options[ $label ] = array(
				'label' => $label,
				'value' => '' === $value ? $label : $value,
			);
		}

		return array_values( $options );
	}

	/**
	 * Keeps only the characters a formula may contain.
	 *
	 * @param string $formula Raw formula.
	 * @return string
	 */
	private static function sanitize_formula( $formula ) {
		return trim( preg_replace( '/[^0-9a-z_{}+\-*\/(). ]/', '', strtolower( (string) $formula ) ) );
	}

	/**
	 * Returns a numeric string, or an empty string when no number was given.
	 *
	 * @param mixed $value Raw value.
	 * @return string
	 */
	private static function sanitize_optional_number( $value ) {
		return is_numeric( $value ) ? (string) ( $value + 0 ) : '';
	}

	/**
	 * Sanitizes a comma separated list of email addresses.
	 *
	 * @param string $list Raw list.
	 * @return string
	 */
	private static function sanitize_email_list( $list ) {
		$emails = array();

		foreach ( explode( ',', (string) $list ) as $email ) {
			$email = sanitize_email( trim( $email ) );
			if ( $email && is_email( $email ) ) {
				$emails[] = $email;
			}
		}

		return implode( ', ', array_unique( $emails ) );
	}
}
