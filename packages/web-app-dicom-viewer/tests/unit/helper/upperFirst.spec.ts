import { upperFirst } from '../../../src/helper/upperFirst'

describe('upperFirst', () => {
  it('capitalizes the first character only', () => {
    expect(upperFirst('patient name')).toBe('Patient name')
    expect(upperFirst('fRED')).toBe('FRED')
  })
  it('returns an empty string unchanged', () => {
    expect(upperFirst('')).toBe('')
  })
})
