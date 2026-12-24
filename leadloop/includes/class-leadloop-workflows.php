<?php
/**
 * Stores and loads automation workflows.
 *
 * A workflow is a private post: one trigger plus an ordered list of steps,
 * both kept in post meta.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Workflow repository and schema sanitizer.
 */
class LeadLoop_Workflows {

	const POST_TYPE    = 'leadloop_workflow';
	const META_TRIGGER = '_leadloop_trigger';
	const META_STEPS   = '_leadloop_steps';
	const META_ENABLED = '_leadloop_enabled';
	const MAX_STEPS    = 50;

	/**
	 * Wait units and their length in seconds.
	 */
	const WAIT_UNITS = array(
		'minutes' => MINUTE_IN_SECONDS,
		'hours'   => HOUR_IN_SECONDS,
		'days'    => DAY_IN_SECONDS,
	);

	/**
	 * Condition rules that compare an answer of the triggering submission.
	 */
	const FIELD_RULES = array( 'field_equals', 'field_not_equals', 'field_contains', 'field_greater', 'field_less', 'field_empty', 'field_not_empty' );

	/**
	 * Condition rules that look at the contact's tags.
	 */
	const TAG_RULES = array( 'has_tag', 'not_has_tag' );

	/**
	 * Registers the private post type that holds workflows.
	 */
	public static function register_post_type() {
		register_post_type(
			self::POST_TYPE,
			array(
				'labels'       => array( 'name' => __( 'Workflows', 'leadloop' ) ),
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
	 * Trigger types and their labels.
	 *
	 * @return array
	 */
	public static function trigger_types() {
		return array(
			'form_submitted'  => __( 'A form is submitted', 'leadloop' ),
			'tag_added'       => __( 'A tag is added to a contact', 'leadloop' ),
			'tag_removed'     => __( 'A tag is removed from a contact', 'leadloop' ),
			'contact_created' => __( 'A new contact is created', 'leadloop' ),
		);
	}

	/**
	 * Step types and their labels.
	 *
	 * @return array
	 */
	public static function step_types() {
		return array(
			'send_email' => __( 'Send an email', 'leadloop' ),
			'add_tag'    => __( 'Add tags', 'leadloop' ),
			'remove_tag' => __( 'Remove tags', 'leadloop' ),
			'webhook'    => __( 'Send a webhook', 'leadloop' ),
			'wait'       => __( 'Wait', 'leadloop' ),
			'condition'  => __( 'Continue only if', 'leadloop' ),
		);
	}

	/**
	 * A blank workflow for the editor.
	 *
	 * @return array
	 */
	public static function default_workflow() {
		return array(
			'id'      => 0,
			'title'   => '',
			'enabled' => false,
			'trigger' => self::sanitize_trigger( array() ),
			'steps'   => array(),
		);
	}

	/**
	 * Loads a workflow.
	 *
	 * @param int $workflow_id Workflow post ID.
	 * @return array|null
	 */
	public static function get( $workflow_id ) {
		$post = get_post( (int) $workflow_id );

		if ( ! $post || self::POST_TYPE !== $post->post_type || 'publish' !== $post->post_status ) {
			return null;
		}

		$trigger = get_post_meta( $post->ID, self::META_TRIGGER, true );
		$steps   = get_post_meta( $post->ID, self::META_STEPS, true );

		return array(
			'id'      => (int) $post->ID,
			'title'   => $post->post_title,
			'enabled' => '1' === get_post_meta( $post->ID, self::META_ENABLED, true ),
			'trigger' => self::sanitize_trigger( is_array( $trigger ) ? $trigger : array() ),
			'steps'   => is_array( $steps ) ? $steps : array(),
		);
	}

	/**
	 * Lists all workflows, newest first.
	 *
	 * @return array Workflow arrays.
	 */
	public static function all() {
		$posts = get_posts(
			array(
				'post_type'      => self::POST_TYPE,
				'post_status'    => 'publish',
				'posts_per_page' => -1,
				'orderby'        => 'date',
				'order'          => 'DESC',
				'fields'         => 'ids',
			)
		);

		return array_values( array_filter( array_map( array( __CLASS__, 'get' ), $posts ) ) );
	}

	/**
	 * Lists the enabled workflows that start on a trigger type.
	 *
	 * @param string $trigger_type Trigger type.
	 * @return array Workflow arrays.
	 */
	public static function enabled_for_trigger( $trigger_type ) {
		return array_values(
			array_filter(
				self::all(),
				static function ( $workflow ) use ( $trigger_type ) {
					return $workflow['enabled'] && $workflow['trigger']['type'] === $trigger_type && $workflow['steps'];
				}
			)
		);
	}

	/**
	 * Creates or updates a workflow.
	 *
	 * @param int   $workflow_id Workflow ID, or 0 to create one.
	 * @param array $data        Raw title, enabled, trigger and steps from the editor.
	 * @return int|WP_Error Workflow ID on success.
	 */
	public static function save( $workflow_id, array $data ) {
		$workflow_id = (int) $workflow_id;
		$title       = sanitize_text_field( is_string( $data['title'] ?? null ) ? $data['title'] : '' );

		if ( '' === $title ) {
			$title = __( 'Untitled workflow', 'leadloop' );
		}

		if ( $workflow_id && ! self::get( $workflow_id ) ) {
			return new WP_Error( 'leadloop_workflow_not_found', __( 'Workflow not found.', 'leadloop' ), array( 'status' => 404 ) );
		}

		$post_data = array(
			'post_type'   => self::POST_TYPE,
			'post_status' => 'publish',
			'post_title'  => wp_slash( $title ),
		);

		if ( $workflow_id ) {
			$post_data['ID'] = $workflow_id;
			$result          = wp_update_post( $post_data, true );
		} else {
			$result = wp_insert_post( $post_data, true );
		}

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		update_post_meta( $result, self::META_TRIGGER, wp_slash( self::sanitize_trigger( $data['trigger'] ?? array() ) ) );
		update_post_meta( $result, self::META_STEPS, wp_slash( self::sanitize_steps( $data['steps'] ?? array() ) ) );
		self::set_enabled( $result, ! empty( $data['enabled'] ) );

		return (int) $result;
	}

	/**
	 * Switches a workflow on or off.
	 *
	 * @param int  $workflow_id Workflow ID.
	 * @param bool $enabled     Whether the workflow should run.
	 */
	public static function set_enabled( $workflow_id, $enabled ) {
		update_post_meta( (int) $workflow_id, self::META_ENABLED, $enabled ? '1' : '0' );
	}

	/**
	 * Permanently deletes a workflow and its run history.
	 *
	 * @param int $workflow_id Workflow ID.
	 * @return bool
	 */
	public static function delete( $workflow_id ) {
		if ( ! self::get( $workflow_id ) ) {
			return false;
		}

		LeadLoop_Workflow_Runs::delete_by_workflow( $workflow_id );

		return (bool) wp_delete_post( (int) $workflow_id, true );
	}

	/**
	 * Describes a workflow's trigger in one sentence for list screens.
	 *
	 * @param array $workflow Workflow data.
	 * @return string
	 */
	public static function describe_trigger( array $workflow ) {
		$trigger = $workflow['trigger'];

		switch ( $trigger['type'] ) {
			case 'form_submitted':
				$form = $trigger['form_id'] ? LeadLoop_Forms::get( $trigger['form_id'] ) : null;

				if ( $trigger['form_id'] && ! $form ) {
					return __( 'When a form that no longer exists is submitted', 'leadloop' );
				}

				/* translators: %s: form name. */
				return $form ? sprintf( __( 'When "%s" is submitted', 'leadloop' ), $form['title'] ) : __( 'When any form is submitted', 'leadloop' );

			case 'tag_added':
				/* translators: %s: tag name. */
				return '' !== $trigger['tag'] ? sprintf( __( 'When the tag "%s" is added', 'leadloop' ), $trigger['tag'] ) : __( 'When any tag is added', 'leadloop' );

			case 'tag_removed':
				/* translators: %s: tag name. */
				return '' !== $trigger['tag'] ? sprintf( __( 'When the tag "%s" is removed', 'leadloop' ), $trigger['tag'] ) : __( 'When any tag is removed', 'leadloop' );

			default:
				return __( 'When a new contact is created', 'leadloop' );
		}
	}

	/**
	 * Sanitizes a trigger.
	 *
	 * @param mixed $raw Raw trigger.
	 * @return array Type, form ID (0 = any form) and tag name ('' = any tag).
	 */
	public static function sanitize_trigger( $raw ) {
		$raw  = is_array( $raw ) ? $raw : array();
		$type = is_string( $raw['type'] ?? null ) && array_key_exists( $raw['type'], self::trigger_types() ) ? $raw['type'] : 'form_submitted';

		return array(
			'type'    => $type,
			'form_id' => 'form_submitted' === $type ? absint( $raw['form_id'] ?? 0 ) : 0,
			'tag'     => in_array( $type, array( 'tag_added', 'tag_removed' ), true ) ? self::single_tag( $raw['tag'] ?? '' ) : '',
		);
	}

	/**
	 * Sanitizes the step list sent by the editor.
	 *
	 * @param mixed $raw_steps Raw steps.
	 * @return array
	 */
	public static function sanitize_steps( $raw_steps ) {
		$steps    = array();
		$used_ids = array();

		if ( ! is_array( $raw_steps ) ) {
			return $steps;
		}

		foreach ( array_slice( $raw_steps, 0, self::MAX_STEPS ) as $raw ) {
			if ( ! is_array( $raw ) || ! is_string( $raw['type'] ?? null ) || ! array_key_exists( $raw['type'], self::step_types() ) ) {
				continue;
			}

			$step_id = sanitize_key( $raw['id'] ?? '' );

			if ( '' === $step_id || in_array( $step_id, $used_ids, true ) ) {
				$step_id = 's_' . strtolower( wp_generate_password( 8, false ) );
			}

			$used_ids[] = $step_id;

			$steps[] = array_merge(
				array(
					'id'   => $step_id,
					'type' => $raw['type'],
				),
				self::sanitize_step_settings( $raw['type'], $raw )
			);
		}

		return $steps;
	}

	/**
	 * Sanitizes the settings of one step.
	 *
	 * @param string $type Step type.
	 * @param array  $raw  Raw step.
	 * @return array
	 */
	private static function sanitize_step_settings( $type, array $raw ) {
		switch ( $type ) {
			case 'send_email':
				$to_address = sanitize_email( is_string( $raw['to_address'] ?? null ) ? $raw['to_address'] : '' );

				return array(
					'to'         => 'custom' === ( $raw['to'] ?? '' ) ? 'custom' : 'contact',
					'to_address' => is_email( $to_address ) ? $to_address : '',
					'subject'    => sanitize_text_field( is_string( $raw['subject'] ?? null ) ? $raw['subject'] : '' ),
					'message'    => sanitize_textarea_field( is_string( $raw['message'] ?? null ) ? $raw['message'] : '' ),
				);

			case 'add_tag':
			case 'remove_tag':
				return array( 'tags' => implode( ', ', LeadLoop_Tags::parse_names( is_string( $raw['tags'] ?? null ) ? $raw['tags'] : '' ) ) );

			case 'webhook':
				return array( 'url' => esc_url_raw( trim( is_string( $raw['url'] ?? null ) ? $raw['url'] : '' ), array( 'http', 'https' ) ) );

			case 'wait':
				$unit = is_string( $raw['unit'] ?? null ) && isset( self::WAIT_UNITS[ $raw['unit'] ] ) ? $raw['unit'] : 'minutes';

				return array(
					'amount' => min( 1000, max( 1, absint( $raw['amount'] ?? 1 ) ) ),
					'unit'   => $unit,
				);

			default:
				$rule = is_string( $raw['rule'] ?? null ) && in_array( $raw['rule'], array_merge( self::TAG_RULES, self::FIELD_RULES ), true ) ? $raw['rule'] : 'has_tag';

				return array(
					'rule'     => $rule,
					'tag'      => self::single_tag( $raw['tag'] ?? '' ),
					'field_id' => preg_replace( '/[^a-z0-9_]/', '', strtolower( is_string( $raw['field_id'] ?? null ) ? $raw['field_id'] : '' ) ),
					'value'    => sanitize_text_field( is_scalar( $raw['value'] ?? null ) ? (string) $raw['value'] : '' ),
				);
		}
	}

	/**
	 * Reduces input to one clean tag name.
	 *
	 * @param mixed $raw Raw tag name.
	 * @return string
	 */
	private static function single_tag( $raw ) {
		$names = LeadLoop_Tags::parse_names( is_string( $raw ) ? $raw : '' );

		return $names ? $names[0] : '';
	}
}
