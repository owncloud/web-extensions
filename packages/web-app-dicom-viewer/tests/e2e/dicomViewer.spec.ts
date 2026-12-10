import { test, ConsoleMessage, Page, expect } from '@playwright/test'
import { FilesAppBar } from '../../../../support/pages/filesAppBarActions'
import { FilesPage } from '../../../../support/pages/filesPage'
import { DicomViewerPage } from '../../../../support/pages/dicomViewerPage'
import { loginAsUser, logout } from '../../../../support/helpers/authHelper'

const patientName = 'CompressedSamples^MR1'

let adminPage: Page
let cspMessages: string[]

test.beforeEach(async ({ browser }) => {
  const admin = await loginAsUser(browser, 'admin', 'admin')
  adminPage = admin.page
  cspMessages = []
  const collectCspMessages = (message: ConsoleMessage) => {
    const text = message.text()
    // font-src violations come from the Web runtime itself, not from the viewer
    if (/content security policy/i.test(text) && !text.startsWith('Loading the font')) {
      cspMessages.push(text)
    }
  }
  adminPage.on('console', collectCspMessages)
  // images are decoded in web workers, whose console isn't part of the page's
  adminPage.on('worker', (worker) => worker.on('console', collectCspMessages))
})

test.afterEach(async () => {
  const files = new FilesPage(adminPage)
  await files.deleteAllFromPersonal()
  await logout(adminPage)
})

const openDicomFile = async (fileName: string) => {
  await new FilesAppBar(adminPage).uploadFile(fileName)
  await new FilesPage(adminPage).getResourceNameSelector(fileName).click()
  return new DicomViewerPage(adminPage)
}

test('previews an uncompressed DICOM file and its metadata', async () => {
  const viewer = await openDicomFile('MR_small.dcm')

  await expect(viewer.canvas).toBeVisible()
  await expect(viewer.vipPatientName).toContainText(patientName)

  await viewer.showMetadataBtn.click()
  await expect(viewer.sidebarPatientName).toContainText(patientName)
  await expect(viewer.sidebarImageSize).toHaveText('64 x 64')

  await viewer.closeSidebarBtn.click()
  await expect(viewer.sidebar).toBeHidden()

  expect(cspMessages).toEqual([])
})

test('previews a JPEG-LS compressed DICOM file', async () => {
  const viewer = await openDicomFile('MR_small_jpeg_ls_lossless.dcm')

  await expect(viewer.canvas).toBeVisible()
  await expect(viewer.vipPatientName).toContainText(patientName)

  await viewer.showMetadataBtn.click()
  await expect(viewer.sidebarImageSize).toHaveText('64 x 64')

  expect(cspMessages).toEqual([])
})
