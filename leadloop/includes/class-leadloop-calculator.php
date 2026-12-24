<?php
/**
 * Safe arithmetic evaluator for calculation fields.
 *
 * Supports numbers, + - * /, parentheses and {field_id} tokens.
 * The same grammar is implemented in assets/js/frontend.js.
 *
 * @package LeadLoop
 */

defined( 'ABSPATH' ) || exit;

/**
 * Evaluates calculation formulas without eval().
 */
class LeadLoop_Calculator {

	/**
	 * Remaining tokens of the formula being parsed.
	 *
	 * @var array
	 */
	private $tokens = array();

	/**
	 * Index of the token being read.
	 *
	 * @var int
	 */
	private $position = 0;

	/**
	 * Evaluates a formula.
	 *
	 * @param string $formula Formula such as "{number_1} * 2 + 10".
	 * @param array  $numbers Numeric value of each field keyed by field id.
	 * @return float|null Result, or null when the formula is invalid.
	 */
	public static function evaluate( $formula, array $numbers ) {
		$parser         = new self();
		$parser->tokens = self::tokenize( (string) $formula, $numbers );

		if ( null === $parser->tokens || empty( $parser->tokens ) ) {
			return null;
		}

		try {
			$result = $parser->parse_expression();
		} catch ( InvalidArgumentException $exception ) {
			return null;
		}

		if ( $parser->position < count( $parser->tokens ) || ! is_finite( $result ) ) {
			return null;
		}

		return $result;
	}

	/**
	 * Splits a formula into number and operator tokens.
	 *
	 * @param string $formula Raw formula.
	 * @param array  $numbers Numeric value of each field keyed by field id.
	 * @return array|null Tokens, or null when an unknown character is found.
	 */
	private static function tokenize( $formula, array $numbers ) {
		$tokens = array();
		$length = strlen( $formula );
		$index  = 0;

		while ( $index < $length ) {
			$character = $formula[ $index ];

			if ( ctype_space( $character ) ) {
				++$index;
				continue;
			}

			if ( false !== strpos( '+-*/()', $character ) ) {
				$tokens[] = $character;
				++$index;
				continue;
			}

			if ( '{' === $character ) {
				$end = strpos( $formula, '}', $index );
				if ( false === $end ) {
					return null;
				}
				$field_id = substr( $formula, $index + 1, $end - $index - 1 );
				if ( ! preg_match( '/^[a-z0-9_]*$/', $field_id ) ) {
					return null;
				}
				$tokens[] = isset( $numbers[ $field_id ] ) ? (float) $numbers[ $field_id ] : 0.0;
				$index    = $end + 1;
				continue;
			}

			if ( preg_match( '/\G\d+(\.\d+)?|\G\.\d+/', $formula, $match, 0, $index ) ) {
				$tokens[] = (float) $match[0];
				$index   += strlen( $match[0] );
				continue;
			}

			return null;
		}

		return $tokens;
	}

	/**
	 * Parses addition and subtraction.
	 *
	 * @return float
	 */
	private function parse_expression() {
		$value = $this->parse_term();

		while ( in_array( $this->peek(), array( '+', '-' ), true ) ) {
			$operator = $this->tokens[ $this->position++ ];
			$right    = $this->parse_term();
			$value    = '+' === $operator ? $value + $right : $value - $right;
		}

		return $value;
	}

	/**
	 * Parses multiplication and division. Division by zero yields zero.
	 *
	 * @return float
	 */
	private function parse_term() {
		$value = $this->parse_factor();

		while ( in_array( $this->peek(), array( '*', '/' ), true ) ) {
			$operator = $this->tokens[ $this->position++ ];
			$right    = $this->parse_factor();

			if ( '*' === $operator ) {
				$value *= $right;
			} else {
				$value = 0.0 === (float) $right ? 0.0 : $value / $right;
			}
		}

		return $value;
	}

	/**
	 * Parses a number, a signed factor or a parenthesised expression.
	 *
	 * @return float
	 * @throws InvalidArgumentException When the formula is malformed.
	 */
	private function parse_factor() {
		$token = $this->peek();

		if ( null === $token ) {
			throw new InvalidArgumentException( 'Unexpected end of formula.' );
		}

		++$this->position;

		if ( is_float( $token ) ) {
			return $token;
		}

		if ( '-' === $token ) {
			return -$this->parse_factor();
		}

		if ( '+' === $token ) {
			return $this->parse_factor();
		}

		if ( '(' === $token ) {
			$value = $this->parse_expression();
			if ( ')' !== $this->peek() ) {
				throw new InvalidArgumentException( 'Missing closing parenthesis.' );
			}
			++$this->position;
			return $value;
		}

		throw new InvalidArgumentException( 'Unexpected token.' );
	}

	/**
	 * Returns the current token without consuming it.
	 *
	 * @return float|string|null
	 */
	private function peek() {
		return $this->tokens[ $this->position ] ?? null;
	}
}
