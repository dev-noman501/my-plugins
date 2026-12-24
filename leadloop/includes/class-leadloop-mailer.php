<?php
/**
 * Builds and sends the plugin's emails.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Form emails and the templated emails used by workflows.
 */
class LeadLoop_Mailer {

	const ALL_FIELDS_TAG = '{all_fields}';

	/**
	 * Sends every email enabled in the form settings.
	 *
	 * @param array $form  Form data from LeadLoop_Forms::get().
	 * @param array $entry Clean answers from LeadLoop_Validator.
	 */
	public static function send( array $form, array $entry ) {
		$settings = $form['settings'];
		$tags     = self::submission_tags( $form, $entry );

		if ( $settings['notify_enabled'] ) {
			$recipients = '' !== $settings['notify_to'] ? $settings['notify_to'] : get_option( 'admin_email' );
			$reply_to   = self::first_email( $entry );

			self::send_html(
				$recipients,
				self::fill_subject( $settings['notify_subject'], $tags ),
				self::fields_table( $entry ),
				$reply_to ? array( 'Reply-To: ' . $reply_to ) : array()
			);
		}

		$reply_address = $tags[ '{' . $settings['reply_field'] . '}' ] ?? '';

		if ( $settings['reply_enabled'] && is_email( $reply_address ) ) {
			self::send_templated( $reply_address, $settings['reply_subject'], $settings['reply_message'], $tags, $entry );
		}
	}

	/**
	 * Sends an email written as a subject and message template with merge tags.
	 *
	 * @param string $to       Recipient address, or several separated by commas.
	 * @param string $subject  Subject template.
	 * @param string $message  Plain-text message template; line breaks are kept.
	 * @param array  $tags     Raw replacement value per tag, e.g. '{name}' => 'Jane'.
	 * @param array  $entry    Answers shown where the message uses {all_fields}; may be empty.
	 * @return bool Whether the email was handed to the mail system.
	 */
	public static function send_templated( $to, $subject, $message, array $tags, array $entry = array() ) {
		return self::send_html( $to, self::fill_subject( $subject, $tags ), self::fill_message( $message, $tags, $entry ) );
	}

	/**
	 * Merge tags available for a form submission.
	 *
	 * @param array $form  Form data.
	 * @param array $entry Clean answers.
	 * @return array Raw replacement value per tag.
	 */
	public static function submission_tags( array $form, array $entry ) {
		$tags = array(
			'{form_title}' => $form['title'],
			'{site_name}'  => self::site_name(),
		);

		foreach ( $entry as $answer ) {
			$tags[ '{' . $answer['id'] . '}' ] = (string) $answer['value'];
		}

		return $tags;
	}

	/**
	 * Returns the site name as plain text.
	 *
	 * @return string
	 */
	public static function site_name() {
		return wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES );
	}

	/**
	 * Fills the merge tags of a subject line.
	 *
	 * @param string $subject Subject template.
	 * @param array  $tags    Raw replacement value per tag.
	 * @return string
	 */
	private static function fill_subject( $subject, array $tags ) {
		// Values are reduced to one line so they cannot inject mail headers.
		return self::single_line( strtr( $subject, array_map( array( __CLASS__, 'single_line' ), $tags ) ) );
	}

	/**
	 * Turns a plain-text message template into the HTML body.
	 *
	 * {all_fields} is resolved on the template itself, so a submitted value
	 * that happens to contain the tag is never expanded.
	 *
	 * @param string $message Message template.
	 * @param array  $tags    Raw replacement value per tag.
	 * @param array  $entry   Answers for {all_fields}.
	 * @return string
	 */
	private static function fill_message( $message, array $tags, array $entry ) {
		$safe_tags = array();

		foreach ( $tags as $tag => $value ) {
			$safe_tags[ $tag ] = esc_html( self::single_line( $value ) );
		}

		$parts = array();

		foreach ( explode( self::ALL_FIELDS_TAG, $message ) as $part ) {
			$parts[] = nl2br( strtr( esc_html( $part ), $safe_tags ) );
		}

		return implode( $entry ? self::fields_table( $entry ) : '', $parts );
	}

	/**
	 * Sends an HTML email wrapped in the plugin's minimal layout.
	 *
	 * @param string $to      Recipient address, or several separated by commas.
	 * @param string $subject Subject line.
	 * @param string $content HTML content.
	 * @param array  $headers Extra mail headers.
	 * @return bool
	 */
	private static function send_html( $to, $subject, $content, array $headers = array() ) {
		$headers[] = 'Content-Type: text/html; charset=UTF-8';
		$body      = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#111827;max-width:640px;">' . $content . '</div>';

		return (bool) wp_mail( $to, $subject, $body, $headers );
	}

	/**
	 * Collapses line breaks in a value.
	 *
	 * @param string $value Value.
	 * @return string
	 */
	private static function single_line( $value ) {
		return trim( preg_replace( '/[\r\n]+/', ' ', (string) $value ) );
	}

	/**
	 * Returns the first valid email address found in the entry.
	 *
	 * @param array $entry Clean answers.
	 * @return string
	 */
	private static function first_email( array $entry ) {
		foreach ( $entry as $answer ) {
			if ( 'email' === $answer['type'] && is_email( $answer['value'] ) ) {
				return $answer['value'];
			}
		}

		return '';
	}

	/**
	 * Renders all answers as an HTML table.
	 *
	 * @param array $entry Clean answers.
	 * @return string
	 */
	private static function fields_table( array $entry ) {
		$rows = '';

		foreach ( $entry as $answer ) {
			$rows .= sprintf(
				'<tr><th align="left" valign="top" style="padding:8px 12px;border-bottom:1px solid #e5e7eb;width:35%%;">%s</th><td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;">%s</td></tr>',
				esc_html( $answer['label'] ),
				nl2br( esc_html( $answer['value'] ) )
			);
		}

		return '<table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:14px;">' . $rows . '</table>';
	}
}
