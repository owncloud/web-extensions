import manifest from '../../public/manifest.json'

describe('manifest', () => {
  it('keeps the app id and entrypoint', () => {
    expect(manifest.id).toBe('com.github.owncloud.web.dicom.viewer')
    expect(manifest.entrypoint).toBe('js/web-app-dicom-viewer.js')
  })
})
