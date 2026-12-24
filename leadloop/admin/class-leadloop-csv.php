<?php
/**
 * Streams CSV downloads.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Shared CSV writer for the admin exports.
 */
class LeadLoop_CSV {

	/**
	 * Characters that make a spreadsheet treat a cell as a formula.
	 */
	const FORMULA_TRIGGERS = array( '=', '+', '-', '@', "\t", "\r" );

	/**
	 * Sends a CSV file to the browser and ends the request.
	 *
	 * @param string $name     File name without date or extension.
	 * @param array  $headings Column headings.
	 * @param array  $rows     Rows of cell values.
	 */
	public static function download( $name, array $headings, array $rows ) {
		$filename = sanitize_file_name( 'leadloop-' . $name . '-' . wp_date( 'Y-m-d' ) . '.csv' );

		nocache_headers();
		header( 'Content-Type: text/csv; charset=utf-8' );
		header( 'Content-Disposition: attachment; filename="' . $filename . '"' );

		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_fopen -- Streams straight to the response.
		$output = fopen( 'php://output', 'w' );

		// Byte order mark so spreadsheet software reads the file as UTF-8.
		fwrite( $output, "\xEF\xBB\xBF" ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_fwrite

		foreach ( array_merge( array( $headings ), $rows ) as $row ) {
			// No escape character, so every quote inside a value is doubled as spreadsheets expect.
			fputcsv( $output, array_map( array( __CLASS__, 'safe_cell' ), $row ), ',', '"', '' );
		}

		fclose( $output ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_fclose
		exit;
	}

	/**
	 * Neutralises a value that a spreadsheet would run as a formula.
	 *
	 * @param mixed $value Cell value.
	 * @return string
	 */
	public static function safe_cell( $value ) {
		$value = (string) $value;

		if ( '' !== $value && in_array( $value[0], self::FORMULA_TRIGGERS, true ) ) {
			return "'" . $value;
		}

		return $value;
	}
}
