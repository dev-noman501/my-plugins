<?php
/**
 * Renders a form on the front end through the [leadloop] shortcode.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Front-end form markup and assets.
 */
class LeadLoop_Renderer {

	const SHORTCODE = 'leadloop';

	/**
	 * Counts rendered forms so each instance gets unique element ids.
	 *
	 * @var int
	 */
	private static $instance_count = 0;

	/**
	 * Registers the shortcode and front-end assets.
	 */
	public static function register() {
		add_shortcode( self::SHORTCODE, array( __CLASS__, 'render_shortcode' ) );

		wp_register_style( 'leadloop-frontend', LEADLOOP_URL . 'assets/css/frontend.css', array(), LEADLOOP_VERSION );
		wp_register_script( 'leadloop-frontend', LEADLOOP_URL . 'assets/js/frontend.js', array(), LEADLOOP_VERSION, true );
		wp_localize_script(
			'leadloop-frontend',
			'leadloopFrontend',
			array(
				'restUrl' => esc_url_raw( rest_url( 'leadloop/v1/' ) ),
				'i18n'    => array(
					'sending' => __( 'Sending…', 'leadloop' ),
					'failed'  => __( 'Something went wrong. Please try again.', 'leadloop' ),
					'fix'     => __( 'Please correct the highlighted fields.', 'leadloop' ),
				),
			)
		);
	}

	/**
	 * Shortcode callback: [leadloop id="12"].
	 *
	 * @param array|string $attributes Shortcode attributes.
	 * @return string
	 */
	public static function render_shortcode( $attributes ) {
		$attributes = shortcode_atts( array( 'id' => 0 ), $attributes, self::SHORTCODE );
		$form       = LeadLoop_Forms::get( absint( $attributes['id'] ) );

		if ( ! $form || empty( $form['fields'] ) ) {
			return current_user_can( leadloop_capability() )
				? '<p class="leadloop-notice">' . esc_html__( 'LeadLoop: this form does not exist or has no fields yet.', 'leadloop' ) . '</p>'
				: '';
		}

		wp_enqueue_style( 'leadloop-frontend' );
		wp_enqueue_script( 'leadloop-frontend' );

		++self::$instance_count;

		$instance = 'leadloop-' . $form['id'] . '-' . self::$instance_count;
		$settings = $form['settings'];

		ob_start();
		?>
		<div class="leadloop-form-wrap" style="<?php echo esc_attr( self::style_variables( $settings['style'] ) ); ?>">
			<form class="leadloop-form" novalidate data-leadloop-config="<?php echo esc_attr( wp_json_encode( self::script_config( $form ) ) ); ?>">
				<div class="leadloop-fields">
					<?php
					foreach ( $form['fields'] as $field ) {
						self::render_field( $field, $instance );
					}
					?>
				</div>
				<div class="leadloop-hp" aria-hidden="true">
					<label for="<?php echo esc_attr( $instance . '-website' ); ?>"><?php esc_html_e( 'Leave this field empty', 'leadloop' ); ?></label>
					<input type="text" id="<?php echo esc_attr( $instance . '-website' ); ?>" name="leadloop_website" tabindex="-1" autocomplete="off">
				</div>
				<div class="leadloop-actions<?php echo $settings['style']['button_full'] ? ' leadloop-actions--full' : ''; ?>">
					<button type="submit" class="leadloop-submit"><?php echo esc_html( $settings['submit_label'] ); ?></button>
				</div>
				<div class="leadloop-message" role="status" aria-live="polite" hidden></div>
				<noscript><p class="leadloop-notice"><?php esc_html_e( 'Please enable JavaScript to submit this form.', 'leadloop' ); ?></p></noscript>
			</form>
		</div>
		<?php
		return ob_get_clean();
	}

	/**
	 * Builds the data the front-end script needs for a form.
	 *
	 * @param array $form Form data.
	 * @return array
	 */
	private static function script_config( array $form ) {
		$config = array(
			'formId'       => $form['id'],
			'calculations' => array(),
			'optionValues' => array(),
		);

		foreach ( $form['fields'] as $field ) {
			if ( 'calculation' === $field['type'] ) {
				$config['calculations'][] = array(
					'id'       => $field['id'],
					'formula'  => $field['formula'],
					'decimals' => $field['decimals'],
					'prefix'   => $field['prefix'],
				);
			}

			if ( isset( $field['options'] ) ) {
				$numbers = array();
				foreach ( $field['options'] as $option ) {
					$numbers[ $option['label'] ] = is_numeric( $option['value'] ) ? (float) $option['value'] : 0;
				}
				$config['optionValues'][ $field['id'] ] = $numbers;
			}
		}

		return $config;
	}

	/**
	 * Converts style settings into CSS custom properties.
	 *
	 * @param array $style Sanitized style settings.
	 * @return string
	 */
	private static function style_variables( array $style ) {
		return sprintf(
			'--leadloop-accent:%s;--leadloop-button-text:%s;--leadloop-label:%s;--leadloop-text:%s;--leadloop-input-bg:%s;--leadloop-border:%s;--leadloop-radius:%dpx;--leadloop-font-size:%dpx;--leadloop-gap:%dpx;--leadloop-max-width:%dpx;',
			$style['accent'],
			$style['button_text'],
			$style['label_color'],
			$style['text_color'],
			$style['input_bg'],
			$style['border_color'],
			$style['radius'],
			$style['font_size'],
			$style['gap'],
			$style['max_width']
		);
	}

	/**
	 * Prints one field.
	 *
	 * @param array  $field    Field definition.
	 * @param string $instance Unique prefix for element ids.
	 */
	private static function render_field( array $field, $instance ) {
		$input_id   = $instance . '-' . $field['id'];
		$is_group   = in_array( $field['type'], array( 'radio', 'checkbox' ), true );
		$required   = ! empty( $field['required'] );
		$wrapper    = $is_group ? 'fieldset' : 'div';
		$label_tag  = $is_group ? 'legend' : 'label';
		$described  = '' !== $field['help'] ? $input_id . '-help' : '';
		$label_html = esc_html( $field['label'] ) . ( $required ? ' <span class="leadloop-required" aria-hidden="true">*</span>' : '' );

		printf(
			'<%s class="leadloop-field leadloop-field--%s leadloop-field--%s" data-field-id="%s" data-field-type="%s">',
			esc_attr( $wrapper ),
			esc_attr( $field['width'] ),
			esc_attr( $field['type'] ),
			esc_attr( $field['id'] ),
			esc_attr( $field['type'] )
		);

		if ( '' !== $field['label'] ) {
			printf(
				'<%1$s class="leadloop-label"%2$s>%3$s</%1$s>',
				esc_attr( $label_tag ),
				$is_group ? '' : ' for="' . esc_attr( $input_id ) . '"',
				wp_kses( $label_html, array( 'span' => array( 'class' => true, 'aria-hidden' => true ) ) )
			);
		}

		self::render_control( $field, $input_id, $required, $described );

		if ( '' !== $field['help'] ) {
			printf( '<p class="leadloop-help" id="%s">%s</p>', esc_attr( $described ), esc_html( $field['help'] ) );
		}

		echo '<p class="leadloop-error" role="alert" hidden></p>';
		printf( '</%s>', esc_attr( $wrapper ) );
	}

	/**
	 * Prints the input control of a field.
	 *
	 * @param array  $field     Field definition.
	 * @param string $input_id  Element id for the control.
	 * @param bool   $required  Whether the field is required.
	 * @param string $described Id of the help text element, if any.
	 */
	private static function render_control( array $field, $input_id, $required, $described ) {
		$common = sprintf(
			' id="%s" name="%s"%s%s',
			esc_attr( $input_id ),
			esc_attr( $field['id'] ),
			$required ? ' required aria-required="true"' : '',
			$described ? ' aria-describedby="' . esc_attr( $described ) . '"' : ''
		);

		if ( isset( $field['placeholder'] ) && '' !== $field['placeholder'] && 'select' !== $field['type'] ) {
			$common .= ' placeholder="' . esc_attr( $field['placeholder'] ) . '"';
		}

		// phpcs:disable WordPress.Security.EscapeOutput.OutputNotEscaped -- $common is built from escaped parts above.
		switch ( $field['type'] ) {
			case 'textarea':
				echo '<textarea class="leadloop-input" rows="4"' . $common . '></textarea>';
				break;

			case 'select':
				echo '<select class="leadloop-input"' . $common . '>';
				printf( '<option value="">%s</option>', esc_html( '' !== $field['placeholder'] ? $field['placeholder'] : __( 'Select…', 'leadloop' ) ) );
				foreach ( $field['options'] as $option ) {
					printf( '<option value="%1$s">%2$s</option>', esc_attr( $option['label'] ), esc_html( $option['label'] ) );
				}
				echo '</select>';
				break;

			case 'radio':
			case 'checkbox':
				echo '<div class="leadloop-choices">';
				foreach ( $field['options'] as $index => $option ) {
					printf(
						'<label class="leadloop-choice"><input type="%1$s" id="%2$s" name="%3$s" value="%4$s"> <span>%5$s</span></label>',
						esc_attr( $field['type'] ),
						esc_attr( $input_id . '-' . $index ),
						esc_attr( $field['id'] ),
						esc_attr( $option['label'] ),
						esc_html( $option['label'] )
					);
				}
				echo '</div>';
				break;

			case 'calculation':
				printf( '<output class="leadloop-calculation" id="%s">%s</output>', esc_attr( $input_id ), esc_html( $field['prefix'] . number_format( 0, $field['decimals'], '.', '' ) ) );
				break;

			case 'number':
				$range  = '' !== $field['min'] ? ' min="' . esc_attr( $field['min'] ) . '"' : '';
				$range .= '' !== $field['max'] ? ' max="' . esc_attr( $field['max'] ) . '"' : '';
				echo '<input type="number" step="any" class="leadloop-input" value="' . esc_attr( $field['default'] ) . '"' . $range . $common . '>';
				break;

			case 'text':
				echo '<input type="text" class="leadloop-input" value="' . esc_attr( $field['default'] ) . '"' . $common . '>';
				break;

			default:
				echo '<input type="' . esc_attr( $field['type'] ) . '" class="leadloop-input"' . $common . '>';
		}
		// phpcs:enable WordPress.Security.EscapeOutput.OutputNotEscaped
	}
}
