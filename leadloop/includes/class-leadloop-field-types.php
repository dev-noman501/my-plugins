<?php
/**
 * Registry of the field types the builder offers.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Describes each field type and which settings it supports.
 */
class LeadLoop_Field_Types {

	/**
	 * Returns all field types keyed by type slug.
	 *
	 * Each type lists the settings it supports so the builder and the
	 * sanitizer work from the same definition.
	 *
	 * @return array
	 */
	public static function all() {
		$types = array(
			'text'        => array(
				'label'    => __( 'Text', 'leadloop' ),
				'supports' => array( 'placeholder', 'required', 'default' ),
			),
			'email'       => array(
				'label'    => __( 'Email', 'leadloop' ),
				'supports' => array( 'placeholder', 'required' ),
			),
			'tel'         => array(
				'label'    => __( 'Phone', 'leadloop' ),
				'supports' => array( 'placeholder', 'required' ),
			),
			'number'      => array(
				'label'    => __( 'Number', 'leadloop' ),
				'supports' => array( 'placeholder', 'required', 'default', 'range' ),
			),
			'textarea'    => array(
				'label'    => __( 'Paragraph', 'leadloop' ),
				'supports' => array( 'placeholder', 'required' ),
			),
			'select'      => array(
				'label'    => __( 'Dropdown', 'leadloop' ),
				'supports' => array( 'placeholder', 'required', 'options' ),
			),
			'radio'       => array(
				'label'    => __( 'Single Choice', 'leadloop' ),
				'supports' => array( 'required', 'options' ),
			),
			'checkbox'    => array(
				'label'    => __( 'Checkboxes', 'leadloop' ),
				'supports' => array( 'required', 'options' ),
			),
			'date'        => array(
				'label'    => __( 'Date', 'leadloop' ),
				'supports' => array( 'required' ),
			),
			'calculation' => array(
				'label'    => __( 'Calculation', 'leadloop' ),
				'supports' => array( 'formula' ),
			),
		);

		return $types;
	}

	/**
	 * Checks whether a type exists.
	 *
	 * @param string $type Field type slug.
	 * @return bool
	 */
	public static function exists( $type ) {
		return array_key_exists( $type, self::all() );
	}

	/**
	 * Checks whether a type supports a setting.
	 *
	 * @param string $type    Field type slug.
	 * @param string $setting Setting name.
	 * @return bool
	 */
	public static function supports( $type, $setting ) {
		$types = self::all();

		return isset( $types[ $type ] ) && in_array( $setting, $types[ $type ]['supports'], true );
	}
}
