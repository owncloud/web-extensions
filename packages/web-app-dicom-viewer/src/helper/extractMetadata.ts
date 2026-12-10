import * as cornerstoneDICOMImageLoader from '@cornerstonejs/dicom-image-loader'
import { DateTime, DateTimeFormatOptions } from 'luxon'
import type { DataSet } from 'dicom-parser'
import { upperFirst } from './upperFirst'

import uids from './uids'

export const fetchDicomImageData = async (imageId: string) => {
  let dicomImageData

  await cornerstoneDICOMImageLoader.wadouri.loadImage(imageId).promise.then(function (dicomImage) {
    dicomImageData = dicomImage.data
  })

  return dicomImageData
}

export const findValueByDicomTagDescription = (
  value: string,
  dicomTags: object
): string | undefined => {
  return Object.keys(dicomTags).find((key) => dicomTags[key] === value)
}

const formatDateTagChecker = (tag: string): boolean => {
  return tag.endsWith('_formatDate')
}

const formatTimeTagChecker = (tag: string): boolean => {
  return tag.endsWith('_formatTime')
}

const addSopTagChecker = (tag: string): boolean => {
  return tag.endsWith('_addSOPuids')
}

export const extractDicomMetadata = async (
  imageData: DataSet,
  tags: string[],
  dicomTags: object,
  language = 'en'
) => {
  const extractedData: { label: string; value: string }[] = []

  // extracting data
  for (const tag of tags) {
    if (tag === undefined || tag === null) {
      continue
    }
    // check if tag contains an extension for date or time or SOP formatting
    const isDate = formatDateTagChecker(tag)
    const isTime = formatTimeTagChecker(tag)
    const isSOP = addSopTagChecker(tag)

    let metadataLabel = tag
    if (isDate || isTime || isSOP) {
      metadataLabel = metadataLabel.slice(0, -11) // cutting off the add-on (_formatDate or _formatTime or _addSOPuids) from the label
    }

    let metadataValue = await imageData.string(
      findValueByDicomTagDescription(metadataLabel, dicomTags)
    )

    if (isDate && metadataValue != undefined && metadataValue.length >= 8) {
      metadataValue = formatDate(metadataValue, language, DateTime.DATE_MED)
    } else if (isTime && metadataValue != undefined && metadataValue.length >= 4) {
      metadataValue = formatTime(metadataValue, language, DateTime.TIME_24_WITH_SECONDS)
    } else if (isSOP && metadataValue != undefined) {
      // adding description of the SOP class uids
      metadataValue += ' [' + uids[metadataValue] + ']'
    }

    extractedData.push({
      label: metadataLabel,
      value: metadataValue
    })
  }

  return extractedData
}

const formatDate = (date: string, language: string, dateFormat: DateTimeFormatOptions): string | undefined => {
  // transforming date into a string that is valid for formatDateFromISO ('YYYY-MM-DDTHH:MM:SS')
  // description of input format see https://dicom.nema.org/dicom/2013/output/chtml/part05/sect_6.2.html, VR Name 'DA'
  // date output format: e.g. DateTime.DATE_MED, DateTime.DATE_SHORT, see https://moment.github.io/luxon/api-docs/index.html

  if (date != undefined && date.length >= 8) {
    const tempDateTimeString =
      date.substring(0, 4) + '-' + date.substring(4, 6) + '-' + date.substring(6, 8) + 'T00:00:00'

    const formattedDate = DateTime.fromISO(tempDateTimeString)
      .setLocale(language)
      .toLocaleString(dateFormat)

    return upperFirst(formattedDate)
  }
  return undefined
}

const formatTime = (time: string, language: string, timeFormat: DateTimeFormatOptions): string | undefined => {
  // transform time string retrieved from dicom metadata into a string that is valid for formatDateFromISO ('YYYY-MM-DDTHH:MM:SS')
  // description of input format see https://dicom.nema.org/dicom/2013/output/chtml/part05/sect_6.2.html, VR Name 'TM'
  // time output format: e.g. DateTime.TIME_SIMPLE, DateTime.TIME_24_WITH_SECONDS, see https://moment.github.io/luxon/api-docs/index.html

  if (time != undefined && time.length >= 4) {
    const tempDateTimeString =
      '1970-01-01T' +
      time.substring(0, 2) +
      ':' +
      time.substring(2, 4) +
      ':' +
      (time.length >= 6 ? time.substring(4, 6) : '00')

    const formattedTime = DateTime.fromISO(tempDateTimeString)
      .setLocale(language)
      .toLocaleString(timeFormat)

    return upperFirst(formattedTime)
  }
  return undefined
}

export const getDicomTagDescription = (dicomTags: object) => {
  return Object.values(dicomTags)
}
