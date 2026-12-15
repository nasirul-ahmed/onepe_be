import BigNumber from 'bignumber.js';

export function toBigDecimal(number: number | string | bigint) {
  return new BigNumber(number.toString());
}

export function add(...numbers: Array<number | string>) {
  if (numbers.length < 2) {
    throw new Error('Addition require at least two numbers');
  }

  return numbers.reduce((sum, num) => sum.plus(toBigDecimal(num)), toBigDecimal(0)).toNumber();
}

export function subtract(...numbers: Array<number | string>): number {
  if (numbers.length < 2) {
    throw new Error('Subtraction requires at least two numbers.');
  }

  return numbers
    .slice(1)
    .reduce((difference, num) => difference.minus(toBigDecimal(num)), toBigDecimal(numbers[0]))
    .toNumber();
}

export function multiply(...numbers: Array<number | string>): number {
  if (numbers.length < 2) {
    throw new Error('Multiplication requires at least two numbers.');
  }

  return numbers.reduce((product, num) => product.times(toBigDecimal(num)), toBigDecimal(1)).toNumber();
}

export function divide(number1: number, number2: number) {
  const firstNumber = toBigDecimal(number1);
  let secondNumber = toBigDecimal(number2);

  if (secondNumber.isZero()) {
    secondNumber = toBigDecimal(1);
  }

  return firstNumber.dividedBy(secondNumber).toNumber();
}
