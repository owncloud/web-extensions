import { Locator, Page } from '@playwright/test'

export class DicomViewerPage {
  readonly page: Page
  readonly canvas: Locator
  readonly vipPatientName: Locator
  readonly showMetadataBtn: Locator
  readonly sidebar: Locator
  readonly sidebarPatientName: Locator
  readonly sidebarImageSize: Locator
  readonly closeSidebarBtn: Locator

  constructor(page: Page) {
    this.page = page
    this.canvas = this.page.locator('#dicom-canvas')
    this.vipPatientName = this.page.locator('#dicom-viewer-vip-metadata > div > span').first()
    this.showMetadataBtn = this.page.locator('.preview-controls .preview-controls-show-metadata')
    this.sidebar = this.page.locator('#dicom-metadata-sidebar-content')
    this.sidebarPatientName = this.page
      .locator('#dicom-metadata-sidebar-content table tr')
      .filter({ has: this.page.locator('th', { hasText: 'Patient Name' }) })
      .locator('td')
      .first()
    // only filled in after cornerstone has decoded the image, so it proves the pixel data was rendered
    this.sidebarImageSize = this.page
      .locator('#dicom-metadata-sidebar-content table tr')
      .filter({ has: this.page.locator('th', { hasText: 'Rows X Columns' }) })
      .locator('td')
      .first()
    this.closeSidebarBtn = this.page.locator('#dicom-metadata-sidebar-header button.header__close')
  }
}
