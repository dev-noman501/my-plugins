<?php
/**
 * Limits how many submissions one visitor can send to a form in a time window.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Per-visitor, per-form submission counter stored in transients.
 */
class LeadLoop_Rate_Limiter {

	const DEFAULT_LIMIT  = 5;
	const DEFAULT_WINDOW = 600;

	/**
	 * Checks whether the current visitor has used up the allowance for a form.
	 *
	 * @param int $form_id Form ID.
	 * @return bool
	 */
	public static function is_limited( $form_id ) {
		$limit = self::limit( $form_id );

		if ( $limit < 1 ) {
			return false;
		}

		$record = self::record( $form_id );

		return $record['count'] >= $limit;
	}

	/**
	 * Counts one accepted submission for the current visitor.
	 *
	 * @param int $form_id Form ID.
	 */
	public static function hit( $form_id ) {
		$key = self::key( $form_id );

		if ( '' === $key ) {
			return;
		}

		$record = self::record( $form_id );

		++$record['count'];

		set_transient( $key, $record, max( 1, $record['expires'] - time() ) );
	}

	/**
	 * Maximum submissions per window. Zero or less disables the limit.
	 *
	 * @param int $form_id Form ID.
	 * @return int
	 */
	private static function limit( $form_id ) {
		/**
		 * Filters how many submissions one visitor may send to a form per window.
		 *
		 * @param int $limit   Maximum submissions. Zero disables the limit.
		 * @param int $form_id Form ID.
		 */
		return (int) apply_filters( 'leadloop_rate_limit', self::DEFAULT_LIMIT, $form_id );
	}

	/**
	 * Returns the visitor's counter for a form, starting a new window when none is running.
	 *
	 * @param int $form_id Form ID.
	 * @return array Count and expiry timestamp.
	 */
	private static function record( $form_id ) {
		$key    = self::key( $form_id );
		$record = '' !== $key ? get_transient( $key ) : false;

		if ( is_array( $record ) && isset( $record['count'], $record['expires'] ) && $record['expires'] > time() ) {
			return $record;
		}

		/**
		 * Filters the length of the rate limit window in seconds.
		 *
		 * @param int $window  Window length in seconds.
		 * @param int $form_id Form ID.
		 */
		$window = max( 1, (int) apply_filters( 'leadloop_rate_limit_window', self::DEFAULT_WINDOW, $form_id ) );

		return array(
			'count'   => 0,
			'expires' => time() + $window,
		);
	}

	/**
	 * Builds the transient key for the current visitor and a form.
	 *
	 * The address is hashed so it is never stored in readable form.
	 *
	 * @param int $form_id Form ID.
	 * @return string Key, or an empty string when the visitor address is unknown.
	 */
	private static function key( $form_id ) {
		$address = isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : '';

		/**
		 * Filters the visitor address used for rate limiting.
		 *
		 * Sites behind a trusted proxy can return the forwarded address here.
		 *
		 * @param string $address Visitor IP address.
		 */
		$address = (string) apply_filters( 'leadloop_client_ip', $address );

		if ( '' === $address ) {
			return '';
		}

		return 'leadloop_rl_' . md5( wp_hash( $address . '|' . (int) $form_id ) );
	}
}
