package io.miragon.intellij.bpmn

import com.intellij.lang.xml.XMLLanguage
import com.intellij.openapi.fileTypes.LanguageFileType
import com.intellij.openapi.util.IconLoader
import javax.swing.Icon

/**
 * Registers `.dmn` as a first-class XML-derived file type, for the same two
 * reasons as [BpmnFileType]: JetBrains' Feature Extractor reads the `extensions`
 * attribute to recommend this plugin for a `*.dmn` file, and the text tab that
 * [DmnFileEditorProvider] keeps beside the modeler stays XML-highlighted.
 */
object DmnFileType : LanguageFileType(XMLLanguage.INSTANCE) {
    override fun getName(): String = "DMN"

    // A language file type reports its language's name, "XML", and the platform flags two of them in
    // one plugin that share it.
    override fun getDisplayName(): String = "DMN"

    override fun getDescription(): String = "DMN decision model"

    override fun getDefaultExtension(): String = "dmn"

    // A dedicated 16x16 glyph, like `/icons/bpmn.svg`; IconLoader swaps in `dmn_dark.svg` under dark themes.
    override fun getIcon(): Icon = IconLoader.getIcon("/icons/dmn.svg", DmnFileType::class.java)
}
